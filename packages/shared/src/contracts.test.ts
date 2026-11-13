import { describe, expect, it } from 'vitest';
import {
  BlobDownloadPresignResponseSchema,
  BlobUploadPresignRequestSchema,
  BlobUploadPresignResponseSchema,
  CreateBoardShareRequestSchema,
  CreateBoardShareResponseSchema,
  DEFAULT_USER_SETTINGS,
  DocumentRecordSchema,
  EDITORIAL_SWATCHES,
  FlashcardReviewRecordSchema,
  HighlightRecordSchema,
  SharedBoardSnapshotSchema,
  StudyBoardRecordSchema,
  SyncPushRequestSchema,
  UserSettingsSchema,
  VocabEntryRecordSchema,
} from './index.js';

describe('@rulmark/shared contracts', () => {
  it('validates canonical editorial swatches without violet', () => {
    expect(EDITORIAL_SWATCHES).toHaveLength(6);
    expect(EDITORIAL_SWATCHES.map((s) => s.id)).toEqual([
      'amber',
      'sage',
      'rose',
      'slate',
      'sand',
      'mint',
    ]);
  });

  it('validates default user settings', () => {
    const parsed = UserSettingsSchema.parse(DEFAULT_USER_SETTINGS);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.highlighting.zKeyMode).toBe('highlight');
    expect(parsed.highlighting.instantDefineEnabled).toBe(false);
    expect(parsed.highlighting.defineAutoTriggerOnHighlight).toBe(true);
    expect(parsed.appearance.boardSketchyStyle).toBe(true);
  });

  it('validates document, highlight, vocab, board, and sync schemas', () => {
    const now = '2026-12-07T09:00:00.000Z';
    const doc = DocumentRecordSchema.parse({
      id: 'doc-1',
      userId: null,
      contentFingerprint: 'sha256:abc123',
      fileSizeBytes: 102400,
      title: 'Cognitive Study Methods',
      originalFilename: '01-cognitive-study-methods.pdf',
      author: 'Rulmark Press',
      pageCount: 4,
      storageMode: 'sample',
      localPathOrKey: '/samples/01-cognitive-study-methods.pdf',
      mountId: null,
      readingStatus: 'reading',
      isPinned: false,
      lastPage: 1,
      lastScrollYRatio: 0,
      lastZoomMode: 'fit-width',
      lastZoomScale: 1,
      tags: ['cognition'],
      lastOpenedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncVersion: 1,
    });
    expect(doc.id).toBe('doc-1');

    const highlight = HighlightRecordSchema.parse({
      id: 'hl-1',
      userId: null,
      documentId: 'doc-1',
      documentFingerprint: 'sha256:abc123',
      kind: 'text_highlight',
      startPage: 1,
      endPage: 1,
      pageSegments: [
        {
          pageNumber: 1,
          rects: [{ x: 0.1, y: 0.2, w: 0.4, h: 0.02 }],
        },
      ],
      textAnchor: {
        exactQuote: 'metacognition improves retention',
        prefix: 'Research shows ',
        suffix: ' over weeks.',
        startPage: 1,
        endPage: 1,
        startItemIndex: 2,
        startCharOffset: 0,
        endItemIndex: 2,
        endCharOffset: 32,
      },
      colorPresetId: 'amber',
      customHex: null,
      opacity: 0.34,
      blendMode: 'auto',
      semanticLabel: 'Key Idea',
      noteMarkdown: null,
      cropKey: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncVersion: 1,
    });
    expect(highlight.kind).toBe('text_highlight');

    const vocab = VocabEntryRecordSchema.parse({
      id: 'voc-1',
      userId: null,
      documentId: 'doc-1',
      documentFingerprint: 'sha256:abc123',
      pageNumber: 1,
      term: 'metacognition',
      lemma: 'metacognition',
      oneWord: 'self-awareness',
      concise: 'Awareness and understanding of one\'s own thought processes.',
      comprehensive:
        'Higher-order cognitive monitoring and regulation used to plan, track, and evaluate learning strategies.',
      partOfSpeech: 'noun',
      phonetic: null,
      synonyms: ['self-reflection', 'introspection'],
      example: 'Metacognition helps students spot gaps before exams.',
      userNote: null,
      masteryLevel: 'new',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncVersion: 1,
    });
    expect(vocab.masteryLevel).toBe('new');

    const board = StudyBoardRecordSchema.parse({
      id: 'board-1',
      userId: null,
      documentId: 'doc-1',
      documentFingerprint: 'sha256:abc123',
      title: 'Study Map',
      viewport: { x: 0, y: 0, zoom: 1 },
      elements: [
        {
          id: 'el-1',
          kind: 'note_card',
          x: 100,
          y: 120,
          w: 240,
          h: 140,
          strokeColor: '#1E242B',
          fillColor: '#FAF8F4',
          strokeWidth: 1.5,
          sketchy: true,
          title: 'Key Concept',
          note: 'Connect retrieval practice to spacing.',
        },
      ],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncVersion: 1,
    });
    expect(board.elements).toHaveLength(1);

    const syncReq = SyncPushRequestSchema.parse({
      clientId: 'browser-1',
      mutations: [
        {
          id: 'mut-1',
          entityType: 'highlight',
          entityId: 'hl-1',
          operation: 'upsert',
          payload: highlight as unknown as Record<string, unknown>,
          clientUpdatedAt: now,
          baseSyncVersion: 0,
        },
      ],
    });
    expect(syncReq.mutations).toHaveLength(1);
  });

  it('validates v1.5 blob presign, flashcard review, and board share schemas', () => {
    const now = '2026-12-08T09:00:00.000Z';

    const uploadReq = BlobUploadPresignRequestSchema.parse({
      documentId: 'doc-1',
      contentFingerprint: 'sha256:abc123',
      encryptedByteLength: 4096,
      ivBase64: 'AAAAAAAAAAAAAAAA',
      saltBase64: 'BBBBBBBBBBBBBBBBBBBBBB==',
    });
    expect(uploadReq.encryptedByteLength).toBe(4096);

    const uploadRes = BlobUploadPresignResponseSchema.parse({
      blobKey: 'users/u1/pdfs/doc-1.enc',
      uploadUrl: 'https://storage.example.com/upload?sig=1',
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      expiresAt: now,
      storageBackend: 's3',
    });
    expect(uploadRes.method).toBe('PUT');

    const downloadRes = BlobDownloadPresignResponseSchema.parse({
      blobKey: uploadRes.blobKey,
      downloadUrl: 'https://storage.example.com/download?sig=1',
      ivBase64: uploadReq.ivBase64,
      saltBase64: uploadReq.saltBase64,
      encryptedByteLength: 4096,
      expiresAt: now,
      storageBackend: 'local',
    });
    expect(downloadRes.storageBackend).toBe('local');

    const review = FlashcardReviewRecordSchema.parse({
      id: 'fc-vocab-voc-1',
      userId: null,
      sourceKind: 'vocab',
      sourceId: 'voc-1',
      documentId: 'doc-1',
      easeFactor: 2.5,
      intervalDays: 6,
      repetitions: 2,
      lapses: 0,
      dueAt: now,
      lastReviewedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncVersion: 1,
    });
    expect(review.repetitions).toBe(2);

    const shareReq = CreateBoardShareRequestSchema.parse({
      boardId: 'board-1',
      title: 'Study Map',
      viewport: { x: 0, y: 0, zoom: 1 },
      elements: [],
      expiresInDays: 30,
    });
    expect(shareReq.expiresInDays).toBe(30);

    const shareRes = CreateBoardShareResponseSchema.parse({
      shareId: 'share_abc123',
      shareUrl: 'http://localhost:5173/app/?share=share_abc123',
      boardId: 'board-1',
      createdAt: now,
      expiresAt: null,
    });
    expect(shareRes.shareId).toBe('share_abc123');

    const snapshot = SharedBoardSnapshotSchema.parse({
      shareId: 'share_abc123',
      boardId: 'board-1',
      title: 'Study Map',
      viewport: { x: 0, y: 0, zoom: 1 },
      elements: [],
      createdAt: now,
      expiresAt: null,
    });
    expect(snapshot.title).toBe('Study Map');
  });
});
