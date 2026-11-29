import { z } from 'zod';

export const BlobStorageBackendSchema = z.enum(['s3', 'local']);

export type BlobStorageBackend = z.infer<typeof BlobStorageBackendSchema>;

export const BlobUploadPresignRequestSchema = z.object({
  documentId: z.string().min(1),
  contentFingerprint: z.string().min(1),
  encryptedByteLength: z.number().int().positive(),
  ivBase64: z.string().min(1),
  saltBase64: z.string().min(1),
});

export type BlobUploadPresignRequest = z.infer<
  typeof BlobUploadPresignRequestSchema
>;

export const BlobUploadPresignResponseSchema = z.object({
  blobKey: z.string().min(1),
  uploadUrl: z.string().url(),
  method: z.literal('PUT'),
  headers: z.record(z.string()),
  expiresAt: z.string(),
  storageBackend: BlobStorageBackendSchema,
});

export type BlobUploadPresignResponse = z.infer<
  typeof BlobUploadPresignResponseSchema
>;

export const BlobDownloadPresignResponseSchema = z.object({
  blobKey: z.string().min(1),
  downloadUrl: z.string().url(),
  ivBase64: z.string().min(1),
  saltBase64: z.string().min(1),
  encryptedByteLength: z.number().int().positive(),
  expiresAt: z.string(),
  storageBackend: BlobStorageBackendSchema,
});

export type BlobDownloadPresignResponse = z.infer<
  typeof BlobDownloadPresignResponseSchema
>;
