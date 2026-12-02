import type {
  DocumentRecord,
  FlashcardRating,
  FlashcardReviewRecord,
  FlashcardSourceKind,
  HighlightRecord,
  MasteryLevel,
  VocabEntryRecord,
} from '@rulmark/shared';
import { db, enqueueSyncMutation } from '../storage/db.js';

export type FlashcardDeckFilter = 'all' | 'vocab' | 'highlight' | 'current_doc';

export interface FlashcardItem {
  reviewId: string;
  sourceKind: FlashcardSourceKind;
  sourceId: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  front: string;
  subtitle: string | null;
  backPrimary: string;
  backSecondary: string | null;
  synonyms: string[];
  review: FlashcardReviewRecord | null;
  isDue: boolean;
}

export interface FlashcardDeckSummary {
  cards: FlashcardItem[];
  dueCount: number;
  newCount: number;
  masteredCount: number;
  totalCount: number;
}

export interface Sm2StateInput {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
}

export interface Sm2ScheduleOutput extends Sm2StateInput {
  dueAt: string;
  lastReviewedAt: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function deriveMasteryFromSchedule(
  repetitions: number,
  intervalDays: number,
): MasteryLevel {
  if (repetitions >= 3 && intervalDays >= 14) {
    return 'mastered';
  }
  if (repetitions >= 1) {
    return 'learning';
  }
  return 'new';
}

export function computeNextSm2Schedule(
  current: Sm2StateInput | null,
  rating: FlashcardRating,
  now = new Date(),
): Sm2ScheduleOutput {
  const prevEase = current?.easeFactor ?? 2.5;
  const prevInterval = current?.intervalDays ?? 0;
  const prevReps = current?.repetitions ?? 0;
  const prevLapses = current?.lapses ?? 0;

  let nextEase = prevEase;
  let nextInterval = 1;
  let nextReps = prevReps;
  let nextLapses = prevLapses;

  if (rating === 'again') {
    nextReps = 0;
    nextInterval = 0;
    nextLapses = prevLapses + 1;
    nextEase = Math.max(1.3, Number((prevEase - 0.2).toFixed(2)));
  } else {
    const quality = rating === 'hard' ? 3 : rating === 'good' ? 4 : 5;
    nextEase = Math.max(
      1.3,
      Number(
        (
          prevEase +
          (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
        ).toFixed(2),
      ),
    );

    if (prevReps === 0) {
      nextInterval = rating === 'hard' ? 1 : rating === 'good' ? 1 : 4;
    } else if (prevReps === 1) {
      nextInterval = rating === 'hard' ? 3 : rating === 'good' ? 6 : 8;
    } else {
      const multiplier =
        rating === 'hard' ? 1.2 : rating === 'good' ? nextEase : nextEase * 1.3;
      nextInterval = Math.max(1, Math.round(prevInterval * multiplier));
    }
    nextReps = prevReps + 1;
  }

  const dueMs =
    nextInterval === 0
      ? now.getTime() + 10 * 60 * 1000
      : now.getTime() + nextInterval * DAY_MS;

  return {
    easeFactor: nextEase,
    intervalDays: nextInterval,
    repetitions: nextReps,
    lapses: nextLapses,
    dueAt: new Date(dueMs).toISOString(),
    lastReviewedAt: now.toISOString(),
  };
}

export function formatIntervalLabel(intervalDays: number): string {
  if (intervalDays <= 0) {
    return '10m';
  }
  if (intervalDays === 1) {
    return '1d';
  }
  if (intervalDays < 14) {
    return `${intervalDays}d`;
  }
  if (intervalDays < 60) {
    return `${Math.round(intervalDays / 7)}w`;
  }
  return `${Math.round(intervalDays / 30)}mo`;
}

export function makeFlashcardReviewId(
  sourceKind: FlashcardSourceKind,
  sourceId: string,
): string {
  return `fc-${sourceKind}-${sourceId}`;
}

export function buildFlashcardDeck(
  vocabEntries: VocabEntryRecord[],
  highlights: HighlightRecord[],
  documents: DocumentRecord[],
  reviews: FlashcardReviewRecord[],
  options: {
    filter?: FlashcardDeckFilter;
    currentDocId?: string | null;
    now?: Date;
  } = {},
): FlashcardDeckSummary {
  const filter = options.filter ?? 'all';
  const nowMs = (options.now ?? new Date()).getTime();
  const docTitleById = new Map(
    documents
      .filter((d) => d.deletedAt === null)
      .map((d) => [d.id, d.title]),
  );
  const reviewById = new Map(
    reviews
      .filter((r) => r.deletedAt === null)
      .map((r) => [r.id, r]),
  );

  const allItems: FlashcardItem[] = [];

  for (const v of vocabEntries) {
    if (v.deletedAt !== null) continue;
    if (filter === 'highlight') continue;
    if (filter === 'current_doc' && v.documentId !== options.currentDocId) continue;

    const reviewId = makeFlashcardReviewId('vocab', v.id);
    const review = reviewById.get(reviewId) ?? null;
    const isDue = review === null || Date.parse(review.dueAt) <= nowMs;
    const docTitle = docTitleById.get(v.documentId) ?? 'Document';

    allItems.push({
      reviewId,
      sourceKind: 'vocab',
      sourceId: v.id,
      documentId: v.documentId,
      documentTitle: docTitle,
      pageNumber: v.pageNumber,
      front: v.term,
      subtitle: [v.partOfSpeech, v.phonetic].filter(Boolean).join(' / ') || null,
      backPrimary: v.concise || v.comprehensive || v.oneWord,
      backSecondary: v.userNote || v.example || (v.comprehensive !== v.concise ? v.comprehensive : null),
      synonyms: v.synonyms,
      review,
      isDue,
    });
  }

  for (const h of highlights) {
    if (h.deletedAt !== null) continue;
    if (filter === 'vocab') continue;
    if (filter === 'current_doc' && h.documentId !== options.currentDocId) continue;

    const quote = h.textAnchor?.exactQuote?.trim() ?? '';
    const note = h.noteMarkdown?.trim() ?? '';
    if (!quote && !note) continue;

    const reviewId = makeFlashcardReviewId('highlight', h.id);
    const review = reviewById.get(reviewId) ?? null;
    const isDue = review === null || Date.parse(review.dueAt) <= nowMs;
    const docTitle = docTitleById.get(h.documentId) ?? 'Document';

    const front = note
      ? `${h.semanticLabel ? `[${h.semanticLabel}] ` : ''}${note}`
      : quote;
    const backPrimary = note && quote ? quote : note || quote;
    const backSecondary =
      note && quote
        ? `${docTitle}, p. ${h.startPage}`
        : `${docTitle}, p. ${h.startPage}`;

    allItems.push({
      reviewId,
      sourceKind: 'highlight',
      sourceId: h.id,
      documentId: h.documentId,
      documentTitle: docTitle,
      pageNumber: h.startPage,
      front,
      subtitle: `${docTitle}, p. ${h.startPage}`,
      backPrimary,
      backSecondary,
      synonyms: [],
      review,
      isDue,
    });
  }

  let dueCount = 0;
  let newCount = 0;
  let masteredCount = 0;

  for (const item of allItems) {
    if (!item.review) {
      newCount += 1;
      dueCount += 1;
    } else {
      if (item.isDue) {
        dueCount += 1;
      }
      if (
        deriveMasteryFromSchedule(
          item.review.repetitions,
          item.review.intervalDays,
        ) === 'mastered'
      ) {
        masteredCount += 1;
      }
    }
  }

  const dueCards = allItems.filter((item) => item.isDue);
  dueCards.sort((a, b) => {
    const aDue = a.review ? Date.parse(a.review.dueAt) : Number.MAX_SAFE_INTEGER;
    const bDue = b.review ? Date.parse(b.review.dueAt) : Number.MAX_SAFE_INTEGER;
    if (aDue !== bDue) {
      return aDue - bDue;
    }
    return a.pageNumber - b.pageNumber || a.front.localeCompare(b.front);
  });

  return {
    cards: dueCards,
    dueCount,
    newCount,
    masteredCount,
    totalCount: allItems.length,
  };
}

export async function recordFlashcardReview(
  card: FlashcardItem,
  rating: FlashcardRating,
  now = new Date(),
): Promise<FlashcardReviewRecord> {
  const existing = await db.flashcard_reviews.get(card.reviewId);
  const schedule = computeNextSm2Schedule(
    existing
      ? {
          easeFactor: existing.easeFactor,
          intervalDays: existing.intervalDays,
          repetitions: existing.repetitions,
          lapses: existing.lapses,
        }
      : null,
    rating,
    now,
  );
  const timestamp = now.toISOString();

  const record: FlashcardReviewRecord = {
    id: card.reviewId,
    userId: existing?.userId ?? null,
    sourceKind: card.sourceKind,
    sourceId: card.sourceId,
    documentId: card.documentId,
    easeFactor: schedule.easeFactor,
    intervalDays: schedule.intervalDays,
    repetitions: schedule.repetitions,
    lapses: schedule.lapses,
    dueAt: schedule.dueAt,
    lastReviewedAt: schedule.lastReviewedAt,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
    deletedAt: null,
    syncVersion: existing?.syncVersion ?? 0,
  };

  await db.transaction(
    'rw',
    [db.flashcard_reviews, db.vocab_entries, db.sync_outbox],
    async () => {
      await db.flashcard_reviews.put(record);
      await enqueueSyncMutation(
        'flashcard_review',
        record.id,
        'upsert',
        record as unknown as Record<string, unknown>,
        record.syncVersion,
      );

      if (card.sourceKind === 'vocab') {
        const vocab = await db.vocab_entries.get(card.sourceId);
        if (vocab && vocab.deletedAt === null) {
          const nextMastery = deriveMasteryFromSchedule(
            schedule.repetitions,
            schedule.intervalDays,
          );
          if (vocab.masteryLevel !== nextMastery) {
            const updatedVocab: VocabEntryRecord = {
              ...vocab,
              masteryLevel: nextMastery,
              updatedAt: timestamp,
            };
            await db.vocab_entries.put(updatedVocab);
            await enqueueSyncMutation(
              'vocab_entry',
              updatedVocab.id,
              'upsert',
              updatedVocab as unknown as Record<string, unknown>,
              updatedVocab.syncVersion,
            );
          }
        }
      }
    },
  );

  return record;
}
