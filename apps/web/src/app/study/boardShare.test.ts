import type { StudyBoardRecord } from '@rulmark/shared';
import { describe, expect, it } from 'vitest';
import {
  decodeOfflineBoardSnapshot,
  encodeOfflineBoardSnapshot,
} from './boardShare.js';

describe('study board read-only snapshot sharing', () => {
  it('roundtrips a board snapshot and strips local cropKey references', () => {
    const board: StudyBoardRecord = {
      id: 'board-1',
      userId: null,
      documentId: 'doc-1',
      documentFingerprint: 'fp-1',
      title: 'Memory Architecture Map',
      viewport: { x: 120, y: -40, zoom: 1.25 },
      elements: [
        {
          id: 'el-1',
          kind: 'crop_card',
          x: 40,
          y: 60,
          w: 240,
          h: 180,
          strokeColor: '#D4941E',
          fillColor: null,
          strokeWidth: 2,
          sketchy: true,
          title: 'Figure 2',
          quote: 'Working memory consolidation pathway',
          cropKey: '/crops/doc-1_hl-1.webp',
        },
      ],
      createdAt: '2026-12-08T10:00:00.000Z',
      updatedAt: '2026-12-08T10:00:00.000Z',
      deletedAt: null,
      syncVersion: 1,
    };

    const encoded = encodeOfflineBoardSnapshot(board);
    expect(encoded.length).toBeGreaterThan(10);
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).not.toContain('=');

    const decoded = decodeOfflineBoardSnapshot(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.boardId).toBe('board-1');
    expect(decoded?.title).toBe('Memory Architecture Map');
    expect(decoded?.viewport).toEqual({ x: 120, y: -40, zoom: 1.25 });
    expect(decoded?.elements[0]?.cropKey).toBeUndefined();
    expect(decoded?.elements[0]?.title).toBe('Figure 2');

    expect(decodeOfflineBoardSnapshot('not-valid-base64url!!!')).toBeNull();
  });
});
