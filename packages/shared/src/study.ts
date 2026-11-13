import { z } from 'zod';
import { SwatchIdSchema } from './palette.js';

export const DefineDepthSchema = z.enum([
  'one_word',
  'concise',
  'comprehensive',
]);

export type DefineDepth = z.infer<typeof DefineDepthSchema>;

export const MasteryLevelSchema = z.enum(['new', 'learning', 'mastered']);

export type MasteryLevel = z.infer<typeof MasteryLevelSchema>;

export const VocabEntryRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  documentId: z.string().min(1),
  documentFingerprint: z.string().min(1),
  pageNumber: z.number().int().positive(),
  term: z.string().min(1),
  lemma: z.string().min(1),
  oneWord: z.string(),
  concise: z.string(),
  comprehensive: z.string(),
  partOfSpeech: z.string().nullable(),
  phonetic: z.string().nullable(),
  synonyms: z.array(z.string()),
  example: z.string().nullable(),
  userNote: z.string().nullable(),
  masteryLevel: MasteryLevelSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type VocabEntryRecord = z.infer<typeof VocabEntryRecordSchema>;

export const NormalizedPointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

export type NormalizedPoint = z.infer<typeof NormalizedPointSchema>;

export const PageStrokeKindSchema = z.enum([
  'freehand',
  'arrow',
  'line',
  'rect',
  'ellipse',
  'text',
]);

export type PageStrokeKind = z.infer<typeof PageStrokeKindSchema>;

export const PageStrokeElementSchema = z.object({
  id: z.string().min(1),
  kind: PageStrokeKindSchema,
  points: z.array(NormalizedPointSchema).optional(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
  strokeColor: z.string().min(1),
  fillColor: z.string().nullable(),
  strokeWidth: z.number().positive(),
  sketchy: z.boolean(),
  text: z.string().optional(),
});

export type PageStrokeElement = z.infer<typeof PageStrokeElementSchema>;

export const PageDrawingRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  documentId: z.string().min(1),
  documentFingerprint: z.string().min(1),
  pageNumber: z.number().int().positive(),
  elements: z.array(PageStrokeElementSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type PageDrawingRecord = z.infer<typeof PageDrawingRecordSchema>;

export const BoardPointSchema = z.object({
  x: z.number(),
  y: z.number(),
});

export type BoardPoint = z.infer<typeof BoardPointSchema>;

export const BoardElementKindSchema = z.enum([
  'highlight_card',
  'vocab_card',
  'note_card',
  'crop_card',
  'freehand',
  'rect',
  'ellipse',
  'arrow',
  'line',
  'text',
]);

export type BoardElementKind = z.infer<typeof BoardElementKindSchema>;

export const BoardElementSchema = z.object({
  id: z.string().min(1),
  kind: BoardElementKindSchema,
  x: z.number(),
  y: z.number(),
  w: z.number().nonnegative(),
  h: z.number().nonnegative(),
  strokeColor: z.string().min(1),
  fillColor: z.string().nullable(),
  strokeWidth: z.number().positive(),
  sketchy: z.boolean(),
  text: z.string().optional(),
  title: z.string().optional(),
  quote: z.string().optional(),
  note: z.string().optional(),
  colorPresetId: SwatchIdSchema.nullable().optional(),
  sourceDocId: z.string().optional(),
  sourcePage: z.number().int().positive().optional(),
  sourceHighlightId: z.string().optional(),
  cropKey: z.string().optional(),
  points: z.array(BoardPointSchema).optional(),
  fromId: z.string().optional(),
  toId: z.string().optional(),
  label: z.string().optional(),
});

export type BoardElement = z.infer<typeof BoardElementSchema>;

export const BoardViewportSchema = z.object({
  x: z.number(),
  y: z.number(),
  zoom: z.number().positive(),
});

export type BoardViewport = z.infer<typeof BoardViewportSchema>;

export const StudyBoardRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  documentId: z.string().nullable(),
  documentFingerprint: z.string().nullable(),
  title: z.string().min(1),
  viewport: BoardViewportSchema,
  elements: z.array(BoardElementSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type StudyBoardRecord = z.infer<typeof StudyBoardRecordSchema>;

export const FlashcardSourceKindSchema = z.enum(['vocab', 'highlight']);

export type FlashcardSourceKind = z.infer<typeof FlashcardSourceKindSchema>;

export const FlashcardRatingSchema = z.enum(['again', 'hard', 'good', 'easy']);

export type FlashcardRating = z.infer<typeof FlashcardRatingSchema>;

export const FlashcardReviewRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  sourceKind: FlashcardSourceKindSchema,
  sourceId: z.string().min(1),
  documentId: z.string().min(1),
  easeFactor: z.number().min(1.3),
  intervalDays: z.number().int().nonnegative(),
  repetitions: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  dueAt: z.string(),
  lastReviewedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type FlashcardReviewRecord = z.infer<typeof FlashcardReviewRecordSchema>;

export const SharedBoardSnapshotSchema = z.object({
  shareId: z.string().min(1),
  boardId: z.string().min(1),
  title: z.string().min(1),
  viewport: BoardViewportSchema,
  elements: z.array(BoardElementSchema),
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
});

export type SharedBoardSnapshot = z.infer<typeof SharedBoardSnapshotSchema>;

export const CreateBoardShareRequestSchema = z.object({
  boardId: z.string().min(1),
  title: z.string().min(1).max(200),
  viewport: BoardViewportSchema,
  elements: z.array(BoardElementSchema),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export type CreateBoardShareRequest = z.infer<
  typeof CreateBoardShareRequestSchema
>;

export const CreateBoardShareResponseSchema = z.object({
  shareId: z.string().min(1),
  shareUrl: z.string().url(),
  boardId: z.string().min(1),
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
});

export type CreateBoardShareResponse = z.infer<
  typeof CreateBoardShareResponseSchema
>;
