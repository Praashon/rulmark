import { z } from 'zod';

export const SyncEntityTypeSchema = z.enum([
  'document',
  'collection',
  'document_collection',
  'bookmark',
  'reading_session',
  'highlight',
  'vocab_entry',
  'page_drawing',
  'study_board',
  'flashcard_review',
  'settings',
]);

export type SyncEntityType = z.infer<typeof SyncEntityTypeSchema>;

export const SyncOperationSchema = z.enum(['upsert', 'delete']);

export type SyncOperation = z.infer<typeof SyncOperationSchema>;

export const SyncMutationSchema = z.object({
  id: z.string().min(1),
  entityType: SyncEntityTypeSchema,
  entityId: z.string().min(1),
  operation: SyncOperationSchema,
  payload: z.record(z.unknown()).nullable(),
  clientUpdatedAt: z.string(),
  baseSyncVersion: z.number().int().nonnegative(),
});

export type SyncMutation = z.infer<typeof SyncMutationSchema>;

export const SyncPushRequestSchema = z.object({
  clientId: z.string().min(1),
  mutations: z.array(SyncMutationSchema),
});

export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;

export const SyncAcceptedMutationSchema = z.object({
  mutationId: z.string().min(1),
  entityId: z.string().min(1),
  syncVersion: z.number().int().nonnegative(),
  serverUpdatedAt: z.string(),
});

export type SyncAcceptedMutation = z.infer<typeof SyncAcceptedMutationSchema>;

export const SyncConflictSchema = z.object({
  mutationId: z.string().min(1),
  entityType: SyncEntityTypeSchema,
  entityId: z.string().min(1),
  reason: z.string(),
  serverRecord: z.record(z.unknown()).nullable(),
  serverSyncVersion: z.number().int().nonnegative(),
});

export type SyncConflict = z.infer<typeof SyncConflictSchema>;

export const SyncPushResponseSchema = z.object({
  accepted: z.array(SyncAcceptedMutationSchema),
  conflicts: z.array(SyncConflictSchema),
  serverCursor: z.string(),
});

export type SyncPushResponse = z.infer<typeof SyncPushResponseSchema>;

export const SyncChangeSchema = z.object({
  entityType: SyncEntityTypeSchema,
  entityId: z.string().min(1),
  operation: SyncOperationSchema,
  payload: z.record(z.unknown()).nullable(),
  syncVersion: z.number().int().nonnegative(),
  updatedAt: z.string(),
});

export type SyncChange = z.infer<typeof SyncChangeSchema>;

export const SyncPullResponseSchema = z.object({
  cursor: z.string(),
  hasMore: z.boolean(),
  changes: z.array(SyncChangeSchema),
});

export type SyncPullResponse = z.infer<typeof SyncPullResponseSchema>;
