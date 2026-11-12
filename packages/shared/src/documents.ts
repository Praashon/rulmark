import { z } from 'zod';
import { HexColorSchema } from './palette.js';

export const StorageModeSchema = z.enum([
  'idb_blob',
  'opfs',
  'fs_handle',
  'sample',
  'remote_ref',
]);

export type StorageMode = z.infer<typeof StorageModeSchema>;

export const ReadingStatusSchema = z.enum([
  'unread',
  'reading',
  'completed',
  'archived',
]);

export type ReadingStatus = z.infer<typeof ReadingStatusSchema>;

export const ZoomModeSchema = z.enum(['fit-width', 'fit-page', 'custom']);

export type ZoomMode = z.infer<typeof ZoomModeSchema>;

export const DocumentRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  contentFingerprint: z.string().min(1),
  fileSizeBytes: z.number().int().nonnegative(),
  title: z.string().min(1),
  originalFilename: z.string().min(1),
  author: z.string().nullable(),
  pageCount: z.number().int().positive(),
  storageMode: StorageModeSchema,
  localPathOrKey: z.string().nullable(),
  mountId: z.string().nullable(),
  readingStatus: ReadingStatusSchema,
  isPinned: z.boolean(),
  lastPage: z.number().int().positive(),
  lastScrollYRatio: z.number().min(0).max(1),
  lastZoomMode: ZoomModeSchema,
  lastZoomScale: z.number().positive(),
  tags: z.array(z.string()),
  lastOpenedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type DocumentRecord = z.infer<typeof DocumentRecordSchema>;

export const CollectionRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  name: z.string().min(1).max(120),
  description: z.string().max(500).nullable(),
  colorHex: HexColorSchema.nullable(),
  sortOrder: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type CollectionRecord = z.infer<typeof CollectionRecordSchema>;

export const DocumentCollectionRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  documentId: z.string().min(1),
  collectionId: z.string().min(1),
  addedAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type DocumentCollectionRecord = z.infer<
  typeof DocumentCollectionRecordSchema
>;

export const BookmarkRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  documentId: z.string().min(1),
  documentFingerprint: z.string().min(1),
  pageNumber: z.number().int().positive(),
  scrollYRatio: z.number().min(0).max(1),
  label: z.string().min(1).max(200),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type BookmarkRecord = z.infer<typeof BookmarkRecordSchema>;

export const ReadingSessionRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  documentId: z.string().min(1),
  documentFingerprint: z.string().min(1),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  durationSeconds: z.number().int().nonnegative(),
  startPage: z.number().int().positive(),
  endPage: z.number().int().positive(),
  pagesViewed: z.array(z.number().int().positive()),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type ReadingSessionRecord = z.infer<typeof ReadingSessionRecordSchema>;
