import {
  getEditorialSwatch,
  type DocumentRecord,
  type ErasePrecision,
  type HighlightRecord,
  type NormalizedRect,
  type PageSegment,
  type TextAnchor,
  type VocabEntryRecord,
} from '@rulmark/shared';

export type OverlapBehavior = 'replace' | 'stack';

export interface EraseRangeInput {
  startPage: number;
  endPage: number;
  textAnchor?: Pick<
    TextAnchor,
    | 'startPage'
    | 'endPage'
    | 'startItemIndex'
    | 'startCharOffset'
    | 'endItemIndex'
    | 'endCharOffset'
  > | null;
  pageSegments?: PageSegment[];
}

export interface ExportHighlightsOptions {
  includeNotes?: boolean;
  includeVocab?: boolean;
}

interface TextCursor {
  page: number;
  itemIndex: number;
  charOffset: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function normalizeRect(rect: NormalizedRect): NormalizedRect | null {
  const x1 = clamp01(rect.x);
  const y1 = clamp01(rect.y);
  const x2 = clamp01(rect.x + rect.w);
  const y2 = clamp01(rect.y + rect.h);
  const w = x2 - x1;
  const h = y2 - y1;
  if (w <= 0.0001 || h <= 0.0001) {
    return null;
  }
  return { x: x1, y: y1, w, h };
}

export function rectsIntersect(a: NormalizedRect, b: NormalizedRect, eps = 0.0005): boolean {
  const aRight = a.x + a.w;
  const aBottom = a.y + a.h;
  const bRight = b.x + b.w;
  const bBottom = b.y + b.h;
  return (
    a.x < bRight - eps &&
    aRight > b.x + eps &&
    a.y < bBottom - eps &&
    aBottom > b.y + eps
  );
}

export function mergeLineRects(
  rects: NormalizedRect[],
  yToleranceNorm = 0.0045,
  xGapToleranceNorm = 0.025,
): NormalizedRect[] {
  const valid: NormalizedRect[] = [];
  for (const raw of rects) {
    const norm = normalizeRect(raw);
    if (norm) {
      valid.push(norm);
    }
  }
  if (valid.length <= 1) {
    return valid;
  }

  valid.sort((a, b) => {
    const aCenterY = a.y + a.h / 2;
    const bCenterY = b.y + b.h / 2;
    if (Math.abs(aCenterY - bCenterY) > yToleranceNorm) {
      return aCenterY - bCenterY;
    }
    return a.x - b.x;
  });

  const merged: NormalizedRect[] = [];
  for (const current of valid) {
    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push({ ...current });
      continue;
    }

    const prevCenterY = prev.y + prev.h / 2;
    const currCenterY = current.y + current.h / 2;
    const sameBaseline =
      Math.abs(prev.y - current.y) <= yToleranceNorm &&
      Math.abs(prevCenterY - currCenterY) <= yToleranceNorm;
    const similarHeight = Math.abs(prev.h - current.h) <= Math.max(yToleranceNorm * 2, 0.009);
    const prevRight = prev.x + prev.w;
    const horizontalClose = current.x <= prevRight + xGapToleranceNorm;

    if (sameBaseline && similarHeight && horizontalClose) {
      const nextX = Math.min(prev.x, current.x);
      const nextY = Math.min(prev.y, current.y);
      const nextRight = Math.max(prevRight, current.x + current.w);
      const nextBottom = Math.max(prev.y + prev.h, current.y + current.h);
      prev.x = nextX;
      prev.y = nextY;
      prev.w = nextRight - nextX;
      prev.h = nextBottom - nextY;
    } else {
      merged.push({ ...current });
    }
  }

  return merged;
}

function compareCursors(a: TextCursor, b: TextCursor): number {
  if (a.page !== b.page) {
    return a.page - b.page;
  }
  if (a.itemIndex !== b.itemIndex) {
    return a.itemIndex - b.itemIndex;
  }
  return a.charOffset - b.charOffset;
}

function anchorStart(anchor: {
  startPage: number;
  startItemIndex: number;
  startCharOffset: number;
}): TextCursor {
  return {
    page: anchor.startPage,
    itemIndex: anchor.startItemIndex,
    charOffset: anchor.startCharOffset,
  };
}

function anchorEnd(anchor: {
  endPage: number;
  endItemIndex: number;
  endCharOffset: number;
}): TextCursor {
  return {
    page: anchor.endPage,
    itemIndex: anchor.endItemIndex,
    charOffset: anchor.endCharOffset,
  };
}

function subtractRectFromList(rect: NormalizedRect, cut: NormalizedRect): NormalizedRect[] {
  if (!rectsIntersect(rect, cut)) {
    return [rect];
  }
  const overlapTop = Math.max(rect.y, cut.y);
  const overlapBottom = Math.min(rect.y + rect.h, cut.y + cut.h);
  const overlapH = overlapBottom - overlapTop;
  if (overlapH <= Math.min(rect.h, cut.h) * 0.45) {
    return [rect];
  }

  const rectRight = rect.x + rect.w;
  const cutRight = cut.x + cut.w;

  const out: NormalizedRect[] = [];
  if (cut.x > rect.x + 0.001) {
    const left = normalizeRect({
      x: rect.x,
      y: rect.y,
      w: cut.x - rect.x,
      h: rect.h,
    });
    if (left) out.push(left);
  }
  if (cutRight < rectRight - 0.001) {
    const right = normalizeRect({
      x: cutRight,
      y: rect.y,
      w: rectRight - cutRight,
      h: rect.h,
    });
    if (right) out.push(right);
  }
  return out;
}

function subtractSegments(
  existingSegments: PageSegment[],
  eraseSegments: PageSegment[],
): PageSegment[] {
  const eraseByPage = new Map<number, NormalizedRect[]>();
  for (const seg of eraseSegments) {
    const list = eraseByPage.get(seg.pageNumber) ?? [];
    list.push(...seg.rects);
    eraseByPage.set(seg.pageNumber, list);
  }

  const nextSegments: PageSegment[] = [];
  for (const seg of existingSegments) {
    const cuts = eraseByPage.get(seg.pageNumber);
    if (!cuts || cuts.length === 0) {
      nextSegments.push({
        pageNumber: seg.pageNumber,
        rects: seg.rects.map((r) => ({ ...r })),
      });
      continue;
    }

    let remainingRects = seg.rects.map((r) => ({ ...r }));
    for (const cut of cuts) {
      const nextRects: NormalizedRect[] = [];
      for (const r of remainingRects) {
        nextRects.push(...subtractRectFromList(r, cut));
      }
      remainingRects = nextRects;
    }

    const merged = mergeLineRects(remainingRects);
    if (merged.length > 0) {
      nextSegments.push({
        pageNumber: seg.pageNumber,
        rects: merged,
      });
    }
  }

  return nextSegments;
}

function sortRectsReadingOrder(rects: NormalizedRect[], yTol = 0.0045): NormalizedRect[] {
  return rects.slice().sort((a, b) => {
    const acy = a.y + a.h / 2;
    const bcy = b.y + b.h / 2;
    if (Math.abs(acy - bcy) > yTol) {
      return acy - bcy;
    }
    return a.x - b.x;
  });
}

function isRectBeforeCut(rect: NormalizedRect, cut: NormalizedRect, yTol = 0.0045): boolean {
  const rcy = rect.y + rect.h / 2;
  const ccy = cut.y + cut.h / 2;
  if (rcy < ccy - yTol) {
    return true;
  }
  if (Math.abs(rcy - ccy) <= yTol) {
    return rect.x + rect.w <= cut.x + 0.003;
  }
  return false;
}

function isRectAfterCut(rect: NormalizedRect, cut: NormalizedRect, yTol = 0.0045): boolean {
  const rcy = rect.y + rect.h / 2;
  const ccy = cut.y + cut.h / 2;
  if (rcy > ccy + yTol) {
    return true;
  }
  if (Math.abs(rcy - ccy) <= yTol) {
    return rect.x >= cut.x + cut.w - 0.003;
  }
  return false;
}

function sliceSegmentsByPages(
  segments: PageSegment[],
  startPage: number,
  endPage: number,
  eraseSegments?: PageSegment[],
  splitSide?: { side: 'left'; boundaryPage: number } | { side: 'right'; boundaryPage: number },
): PageSegment[] {
  const filtered = segments
    .filter((seg) => seg.pageNumber >= startPage && seg.pageNumber <= endPage)
    .map((seg) => ({
      pageNumber: seg.pageNumber,
      rects: seg.rects.map((r) => ({ ...r })),
    }));

  if (eraseSegments && eraseSegments.length > 0) {
    const subtracted = subtractSegments(filtered, eraseSegments);
    if (!splitSide) {
      return subtracted;
    }

    const boundarySeg = eraseSegments.find((s) => s.pageNumber === splitSide.boundaryPage);
    if (!boundarySeg || boundarySeg.rects.length === 0) {
      return subtracted;
    }

    const orderedCuts = sortRectsReadingOrder(boundarySeg.rects);
    const boundaryCut =
      splitSide.side === 'left'
        ? orderedCuts[0]!
        : orderedCuts[orderedCuts.length - 1]!;

    const out: PageSegment[] = [];
    for (const seg of subtracted) {
      if (seg.pageNumber !== splitSide.boundaryPage) {
        out.push(seg);
        continue;
      }
      const keptRects = seg.rects.filter((r) =>
        splitSide.side === 'left'
          ? isRectBeforeCut(r, boundaryCut)
          : isRectAfterCut(r, boundaryCut),
      );
      if (keptRects.length > 0) {
        out.push({ pageNumber: seg.pageNumber, rects: keptRects });
      }
    }
    return out;
  }

  return filtered;
}

function buildTrimmedQuote(
  original: TextAnchor,
  keepStart: TextCursor,
  keepEnd: TextCursor,
): string {
  const quote = original.exactQuote;
  if (!quote) {
    return '';
  }

  if (
    original.startPage === original.endPage &&
    original.startItemIndex === original.endItemIndex &&
    keepStart.page === keepEnd.page &&
    keepStart.itemIndex === keepEnd.itemIndex
  ) {
    const relStart = Math.max(0, keepStart.charOffset - original.startCharOffset);
    const relEnd = Math.max(relStart, keepEnd.charOffset - original.startCharOffset);
    return quote.slice(relStart, relEnd).trim() || quote;
  }

  const totalPages = Math.max(1, original.endPage - original.startPage + 1);
  if (totalPages === 1) {
    const totalItems = Math.max(1, original.endItemIndex - original.startItemIndex + 1);
    const startRatio =
      (keepStart.itemIndex - original.startItemIndex) / totalItems;
    const endRatio =
      (keepEnd.itemIndex - original.startItemIndex + 1) / totalItems;
    const charStart = Math.max(0, Math.floor(startRatio * quote.length));
    const charEnd = Math.min(quote.length, Math.ceil(endRatio * quote.length));
    return quote.slice(charStart, charEnd).trim() || quote;
  }

  return quote;
}

function hasAnySegmentOverlap(a: PageSegment[], b: PageSegment[]): boolean {
  for (const segA of a) {
    const segB = b.find((s) => s.pageNumber === segA.pageNumber);
    if (!segB) continue;
    for (const rA of segA.rects) {
      for (const rB of segB.rects) {
        if (rectsIntersect(rA, rB)) {
          return true;
        }
      }
    }
  }
  return false;
}

function highlightsOverlap(a: HighlightRecord, b: HighlightRecord): boolean {
  if (a.endPage < b.startPage || b.endPage < a.startPage) {
    return false;
  }
  if (a.textAnchor && b.textAnchor) {
    const aStart = anchorStart(a.textAnchor);
    const aEnd = anchorEnd(a.textAnchor);
    const bStart = anchorStart(b.textAnchor);
    const bEnd = anchorEnd(b.textAnchor);
    return compareCursors(aStart, bEnd) < 0 && compareCursors(bStart, aEnd) < 0;
  }
  return hasAnySegmentOverlap(a.pageSegments, b.pageSegments);
}

export function subtractHighlightRange(
  existing: HighlightRecord,
  eraseRange: EraseRangeInput,
  precision: ErasePrecision,
): HighlightRecord[] {
  if (existing.endPage < eraseRange.startPage || eraseRange.endPage < existing.startPage) {
    return [existing];
  }

  const now = new Date().toISOString();

  if (existing.textAnchor && eraseRange.textAnchor) {
    const exStart = anchorStart(existing.textAnchor);
    const exEnd = anchorEnd(existing.textAnchor);
    const erStart = anchorStart(eraseRange.textAnchor);
    const erEnd = anchorEnd(eraseRange.textAnchor);

    const noOverlap =
      compareCursors(erEnd, exStart) <= 0 || compareCursors(erStart, exEnd) >= 0;
    if (noOverlap) {
      return [existing];
    }

    if (precision === 'whole') {
      return [];
    }

    const coversLeft = compareCursors(erStart, exStart) <= 0;
    const coversRight = compareCursors(erEnd, exEnd) >= 0;

    if (coversLeft && coversRight) {
      return [];
    }

    if (coversLeft && !coversRight) {
      const nextSegments = sliceSegmentsByPages(
        existing.pageSegments,
        erEnd.page,
        exEnd.page,
        eraseRange.pageSegments,
      );
      if (nextSegments.length === 0) {
        return [];
      }
      const trimmed: HighlightRecord = {
        ...existing,
        startPage: erEnd.page,
        endPage: exEnd.page,
        pageSegments: nextSegments,
        textAnchor: {
          ...existing.textAnchor,
          exactQuote: buildTrimmedQuote(existing.textAnchor, erEnd, exEnd),
          startPage: erEnd.page,
          startItemIndex: erEnd.itemIndex,
          startCharOffset: erEnd.charOffset,
        },
        updatedAt: now,
      };
      return [trimmed];
    }

    if (!coversLeft && coversRight) {
      const nextSegments = sliceSegmentsByPages(
        existing.pageSegments,
        exStart.page,
        erStart.page,
        eraseRange.pageSegments,
      );
      if (nextSegments.length === 0) {
        return [];
      }
      const trimmed: HighlightRecord = {
        ...existing,
        startPage: exStart.page,
        endPage: erStart.page,
        pageSegments: nextSegments,
        textAnchor: {
          ...existing.textAnchor,
          exactQuote: buildTrimmedQuote(existing.textAnchor, exStart, erStart),
          endPage: erStart.page,
          endItemIndex: erStart.itemIndex,
          endCharOffset: erStart.charOffset,
        },
        updatedAt: now,
      };
      return [trimmed];
    }

    const leftSegments = sliceSegmentsByPages(
      existing.pageSegments,
      exStart.page,
      erStart.page,
      eraseRange.pageSegments,
      { side: 'left', boundaryPage: erStart.page },
    );
    const rightSegments = sliceSegmentsByPages(
      existing.pageSegments,
      erEnd.page,
      exEnd.page,
      eraseRange.pageSegments,
      { side: 'right', boundaryPage: erEnd.page },
    );

    const results: HighlightRecord[] = [];
    if (leftSegments.length > 0) {
      results.push({
        ...existing,
        startPage: exStart.page,
        endPage: erStart.page,
        pageSegments: leftSegments,
        textAnchor: {
          ...existing.textAnchor,
          exactQuote: buildTrimmedQuote(existing.textAnchor, exStart, erStart),
          endPage: erStart.page,
          endItemIndex: erStart.itemIndex,
          endCharOffset: erStart.charOffset,
        },
        updatedAt: now,
      });
    }
    if (rightSegments.length > 0) {
      results.push({
        ...existing,
        id: `${existing.id}_split_${erEnd.page}_${erEnd.itemIndex}_${erEnd.charOffset}`,
        startPage: erEnd.page,
        endPage: exEnd.page,
        pageSegments: rightSegments,
        textAnchor: {
          ...existing.textAnchor,
          exactQuote: buildTrimmedQuote(existing.textAnchor, erEnd, exEnd),
          startPage: erEnd.page,
          startItemIndex: erEnd.itemIndex,
          startCharOffset: erEnd.charOffset,
        },
        updatedAt: now,
      });
    }
    return results;
  }

  if (eraseRange.pageSegments && eraseRange.pageSegments.length > 0) {
    if (!hasAnySegmentOverlap(existing.pageSegments, eraseRange.pageSegments)) {
      return [existing];
    }
    if (precision === 'whole') {
      return [];
    }
    const nextSegments = subtractSegments(existing.pageSegments, eraseRange.pageSegments);
    if (nextSegments.length === 0) {
      return [];
    }
    return [
      {
        ...existing,
        startPage: nextSegments[0]!.pageNumber,
        endPage: nextSegments[nextSegments.length - 1]!.pageNumber,
        pageSegments: nextSegments,
        updatedAt: now,
      },
    ];
  }

  return precision === 'whole' ? [] : [existing];
}

function sameColor(a: HighlightRecord, b: HighlightRecord): boolean {
  if (a.customHex || b.customHex) {
    return (a.customHex ?? '').toLowerCase() === (b.customHex ?? '').toLowerCase();
  }
  return a.colorPresetId === b.colorPresetId;
}

function mergePageSegments(groups: PageSegment[][]): PageSegment[] {
  const byPage = new Map<number, NormalizedRect[]>();
  for (const group of groups) {
    for (const seg of group) {
      const list = byPage.get(seg.pageNumber) ?? [];
      list.push(...seg.rects);
      byPage.set(seg.pageNumber, list);
    }
  }

  const pages = Array.from(byPage.keys()).sort((a, b) => a - b);
  return pages.map((pageNumber) => ({
    pageNumber,
    rects: mergeLineRects(byPage.get(pageNumber) ?? []),
  }));
}

function unionAnchors(a: TextAnchor, b: TextAnchor): TextAnchor {
  const aStart = anchorStart(a);
  const bStart = anchorStart(b);
  const aEnd = anchorEnd(a);
  const bEnd = anchorEnd(b);

  const minStart = compareCursors(aStart, bStart) <= 0 ? aStart : bStart;
  const maxEnd = compareCursors(aEnd, bEnd) >= 0 ? aEnd : bEnd;
  const firstFirst = compareCursors(aStart, bStart) <= 0;
  const firstQuote = firstFirst ? a.exactQuote : b.exactQuote;
  const secondQuote = firstFirst ? b.exactQuote : a.exactQuote;

  let mergedQuote = firstQuote;
  if (secondQuote && !firstQuote.includes(secondQuote)) {
    mergedQuote = `${firstQuote} ${secondQuote}`.trim();
  }

  return {
    exactQuote: mergedQuote,
    prefix: firstFirst ? a.prefix : b.prefix,
    suffix: compareCursors(aEnd, bEnd) >= 0 ? a.suffix : b.suffix,
    startPage: minStart.page,
    endPage: maxEnd.page,
    startItemIndex: minStart.itemIndex,
    startCharOffset: minStart.charOffset,
    endItemIndex: maxEnd.itemIndex,
    endCharOffset: maxEnd.charOffset,
  };
}

export function mergeOverlappingHighlights(
  existingList: HighlightRecord[],
  incoming: HighlightRecord,
  behavior: OverlapBehavior = 'replace',
): HighlightRecord[] {
  const nextList: HighlightRecord[] = [];
  let mergedIncoming: HighlightRecord = {
    ...incoming,
    pageSegments: mergePageSegments([incoming.pageSegments]),
  };

  for (const existing of existingList) {
    if (existing.deletedAt !== null) {
      nextList.push(existing);
      continue;
    }
    if (!highlightsOverlap(existing, mergedIncoming)) {
      nextList.push(existing);
      continue;
    }

    if (sameColor(existing, mergedIncoming)) {
      const combinedSegments = mergePageSegments([
        existing.pageSegments,
        mergedIncoming.pageSegments,
      ]);
      const combinedAnchor =
        existing.textAnchor && mergedIncoming.textAnchor
          ? unionAnchors(existing.textAnchor, mergedIncoming.textAnchor)
          : (mergedIncoming.textAnchor ?? existing.textAnchor);
      const combinedNote =
        mergedIncoming.noteMarkdown ?? existing.noteMarkdown;

      mergedIncoming = {
        ...mergedIncoming,
        startPage: Math.min(existing.startPage, mergedIncoming.startPage),
        endPage: Math.max(existing.endPage, mergedIncoming.endPage),
        pageSegments: combinedSegments,
        textAnchor: combinedAnchor,
        semanticLabel: mergedIncoming.semanticLabel ?? existing.semanticLabel,
        noteMarkdown: combinedNote,
        updatedAt: new Date().toISOString(),
      };
      continue;
    }

    if (behavior === 'stack') {
      nextList.push(existing);
    } else {
      const remaining = subtractHighlightRange(
        existing,
        {
          startPage: mergedIncoming.startPage,
          endPage: mergedIncoming.endPage,
          textAnchor: mergedIncoming.textAnchor,
          pageSegments: mergedIncoming.pageSegments,
        },
        'segment',
      );
      nextList.push(...remaining);
    }
  }

  nextList.push(mergedIncoming);
  return nextList;
}

function resolveColorLabel(h: HighlightRecord): string {
  if (h.semanticLabel && h.semanticLabel.trim().length > 0) {
    return h.semanticLabel.trim();
  }
  if (h.colorPresetId) {
    const swatch = getEditorialSwatch(h.colorPresetId);
    return `${swatch.name} (${swatch.defaultLabel})`;
  }
  return h.customHex ?? 'Custom';
}

export function exportHighlightsMarkdown(
  doc: DocumentRecord,
  highlights: HighlightRecord[],
  vocabEntries: VocabEntryRecord[],
  options: ExportHighlightsOptions = {},
): string {
  const includeNotes = options.includeNotes !== false;
  const includeVocab = options.includeVocab !== false;

  const activeHighlights = highlights
    .filter((h) => h.deletedAt === null)
    .slice()
    .sort((a, b) => a.startPage - b.startPage || a.createdAt.localeCompare(b.createdAt));

  const lines: string[] = [
    `# ${doc.title}`,
    '',
    `- File: ${doc.originalFilename}`,
    `- Author: ${doc.author ?? 'Unknown'}`,
    `- Pages: ${doc.pageCount}`,
    `- Status: ${doc.readingStatus}`,
    '',
    '## Highlights',
    '',
  ];

  if (activeHighlights.length === 0) {
    lines.push('No highlights recorded.');
  } else {
    for (const h of activeHighlights) {
      const colorTag = resolveColorLabel(h);
      const pageTag =
        h.startPage === h.endPage ? `p. ${h.startPage}` : `pp. ${h.startPage}-${h.endPage}`;
      lines.push(`### ${pageTag} - ${colorTag}`);
      if (h.textAnchor?.exactQuote) {
        lines.push(`> ${h.textAnchor.exactQuote.replace(/\n+/g, '\n> ')}`);
      } else {
        lines.push('> [Area Highlight]');
      }
      if (includeNotes && h.noteMarkdown && h.noteMarkdown.trim().length > 0) {
        lines.push('');
        lines.push(`Note: ${h.noteMarkdown.trim()}`);
      }
      lines.push('');
    }
  }

  if (includeVocab) {
    const activeVocab = vocabEntries
      .filter((v) => v.deletedAt === null)
      .slice()
      .sort((a, b) => a.pageNumber - b.pageNumber || a.term.localeCompare(b.term));
    if (activeVocab.length > 0) {
      lines.push('## Vocabulary');
      lines.push('');
      for (const v of activeVocab) {
        const pos = v.partOfSpeech ? ` (${v.partOfSpeech})` : '';
        lines.push(`- **${v.term}**${pos} [p. ${v.pageNumber}]: ${v.concise}`);
        if (includeNotes && v.userNote && v.userNote.trim().length > 0) {
          lines.push(`  - Note: ${v.userNote.trim()}`);
        }
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

export function exportHighlightsJson(
  doc: DocumentRecord,
  highlights: HighlightRecord[],
  vocabEntries: VocabEntryRecord[],
  options: ExportHighlightsOptions = {},
): string {
  const includeNotes = options.includeNotes !== false;
  const includeVocab = options.includeVocab !== false;

  const activeHighlights = highlights
    .filter((h) => h.deletedAt === null)
    .map((h) => ({
      id: h.id,
      kind: h.kind,
      startPage: h.startPage,
      endPage: h.endPage,
      quote: h.textAnchor?.exactQuote ?? null,
      colorPresetId: h.colorPresetId,
      customHex: h.customHex,
      semanticLabel: h.semanticLabel,
      noteMarkdown: includeNotes ? h.noteMarkdown : null,
      pageSegments: h.pageSegments,
      createdAt: h.createdAt,
    }));

  const payload = {
    document: {
      id: doc.id,
      title: doc.title,
      author: doc.author,
      originalFilename: doc.originalFilename,
      pageCount: doc.pageCount,
      contentFingerprint: doc.contentFingerprint,
    },
    exportedAt: new Date().toISOString(),
    highlights: activeHighlights,
    vocab: includeVocab
      ? vocabEntries
          .filter((v) => v.deletedAt === null)
          .map((v) => ({
            id: v.id,
            term: v.term,
            lemma: v.lemma,
            pageNumber: v.pageNumber,
            oneWord: v.oneWord,
            concise: v.concise,
            comprehensive: v.comprehensive,
            partOfSpeech: v.partOfSpeech,
            synonyms: v.synonyms,
            userNote: includeNotes ? v.userNote : null,
          }))
      : [],
  };

  return JSON.stringify(payload, null, 2);
}

function cleanTsvField(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return value.replace(/[\t\r\n]+/g, ' ').trim();
}

export function exportVocabAnkiTsv(
  vocabEntries: VocabEntryRecord[],
  docTitle = '',
): string {
  const active = vocabEntries
    .filter((v) => v.deletedAt === null)
    .slice()
    .sort((a, b) => a.pageNumber - b.pageNumber || a.term.localeCompare(b.term));

  const rows = active.map((v) =>
    [
      cleanTsvField(v.term),
      cleanTsvField(v.lemma),
      cleanTsvField(v.partOfSpeech),
      cleanTsvField(v.concise),
      cleanTsvField(v.comprehensive),
      cleanTsvField(v.example),
      cleanTsvField(v.synonyms.join(', ')),
      cleanTsvField(v.userNote),
      cleanTsvField(docTitle),
    ].join('\t'),
  );

  return rows.join('\n');
}
