import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  RotateCw,
  X,
} from 'lucide-react';
import type { FlashcardRating } from '@rulmark/shared';
import { db } from '../storage/db.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';
import {
  buildFlashcardDeck,
  computeNextSm2Schedule,
  formatIntervalLabel,
  recordFlashcardReview,
  type FlashcardDeckFilter,
  type FlashcardDeckSummary,
} from '../study/flashcards.js';

const FILTER_OPTIONS: Array<[FlashcardDeckFilter, string]> = [
  ['all', 'All'],
  ['vocab', 'Vocabulary'],
  ['highlight', 'Highlights'],
  ['current_doc', 'Current PDF'],
];

const RATING_OPTIONS: Array<{
  rating: FlashcardRating;
  label: string;
  keyHint: string;
  toneClass: string;
}> = [
  { rating: 'again', label: 'Again', keyHint: '1', toneClass: 'rm-fc-rate--again' },
  { rating: 'hard', label: 'Hard', keyHint: '2', toneClass: 'rm-fc-rate--hard' },
  { rating: 'good', label: 'Good', keyHint: '3', toneClass: 'rm-fc-rate--good' },
  { rating: 'easy', label: 'Easy', keyHint: '4', toneClass: 'rm-fc-rate--easy' },
];

export const FlashcardReviewModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.flashcardsOpen);
  const setOpen = useWorkspaceStore((s) => s.setFlashcardsOpen);
  const activeDocId = useWorkspaceStore((s) => s.activeDocId);
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const jumpToPage = useWorkspaceStore((s) => s.jumpToPage);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const [filter, setFilter] = useState<FlashcardDeckFilter>('all');
  const [deck, setDeck] = useState<FlashcardDeckSummary>({
    cards: [],
    dueCount: 0,
    newCount: 0,
    masteredCount: 0,
    totalCount: 0,
  });
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [reviewedInSession, setReviewedInSession] = useState(0);
  const [busy, setBusy] = useState(false);

  const loadDeck = useCallback(async () => {
    const [vocab, highlights, docs, reviews] = await Promise.all([
      db.vocab_entries.filter((v) => v.deletedAt === null).toArray(),
      db.highlights.filter((h) => h.deletedAt === null).toArray(),
      db.documents.filter((d) => d.deletedAt === null).toArray(),
      db.flashcard_reviews.filter((r) => r.deletedAt === null).toArray(),
    ]);

    const nextDeck = buildFlashcardDeck(vocab, highlights, docs, reviews, {
      filter,
      currentDocId: activeDocId,
    });
    setDeck(nextDeck);
    setCardIndex(0);
    setFlipped(false);
  }, [filter, activeDocId]);

  useEffect(() => {
    if (!open) return;
    setReviewedInSession(0);
    void loadDeck();
  }, [open, loadDeck]);

  const activeCard = deck.cards[cardIndex] ?? null;

  const intervalPreviews = useMemo(() => {
    if (!activeCard) {
      return { again: '10m', hard: '1d', good: '1d', easy: '4d' };
    }
    const baseState = activeCard.review
      ? {
          easeFactor: activeCard.review.easeFactor,
          intervalDays: activeCard.review.intervalDays,
          repetitions: activeCard.review.repetitions,
          lapses: activeCard.review.lapses,
        }
      : null;
    return {
      again: formatIntervalLabel(computeNextSm2Schedule(baseState, 'again').intervalDays),
      hard: formatIntervalLabel(computeNextSm2Schedule(baseState, 'hard').intervalDays),
      good: formatIntervalLabel(computeNextSm2Schedule(baseState, 'good').intervalDays),
      easy: formatIntervalLabel(computeNextSm2Schedule(baseState, 'easy').intervalDays),
    };
  }, [activeCard]);

  const handleRate = useCallback(
    async (rating: FlashcardRating) => {
      if (!activeCard || busy) return;
      setBusy(true);
      try {
        await recordFlashcardReview(activeCard, rating);
        setReviewedInSession((c) => c + 1);
        setFlipped(false);

        const nextCards = deck.cards.filter((_, idx) => idx !== cardIndex);
        if (rating === 'again') {
          nextCards.push({ ...activeCard, isDue: true });
        }
        setDeck((prev) => ({
          ...prev,
          cards: nextCards,
          dueCount: nextCards.length,
        }));
        setCardIndex((prevIdx) => (prevIdx >= nextCards.length ? 0 : prevIdx));
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to save review');
      } finally {
        setBusy(false);
      }
    },
    [activeCard, busy, deck.cards, cardIndex, pushToast],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (!activeCard) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setFlipped((f) => !f);
        return;
      }
      if (!flipped) return;
      if (e.key === '1') void handleRate('again');
      else if (e.key === '2') void handleRate('hard');
      else if (e.key === '3') void handleRate('good');
      else if (e.key === '4') void handleRate('easy');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, activeCard, flipped, handleRate, setOpen]);

  if (!open) return null;

  const progressDenom = Math.max(1, deck.cards.length + reviewedInSession);
  const progressPct = Math.round((reviewedInSession / progressDenom) * 100);

  return (
    <div className="rm-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="rm-modal rm-flashcard-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Spaced Repetition Flashcard Review"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rm-flashcard-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <GraduationCap size={18} style={{ color: 'var(--rm-accent)' }} />
            <strong style={{ fontSize: 15, fontFamily: 'var(--rm-font-display)' }}>
              Spaced Repetition Review
            </strong>
          </div>

          <div className="rm-seg" role="group" aria-label="Deck scope">
            {FILTER_OPTIONS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={key === 'current_doc' && !activeDocId}
                className={`rm-seg__btn ${filter === key ? 'is-active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            onClick={() => setOpen(false)}
            aria-label="Close review"
          >
            <X size={16} />
          </button>
        </div>

        <div className="rm-flashcard-stats">
          <span>{deck.dueCount} due</span>
          <span>{deck.newCount} new</span>
          <span>{deck.masteredCount} mastered</span>
          <span>{reviewedInSession} reviewed</span>
          <div className="rm-flashcard-progress">
            <div className="rm-flashcard-progress__bar" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <div className="rm-flashcard-stage">
          {!activeCard ? (
            <div className="rm-flashcard-empty">
              <CheckCircle2 size={32} style={{ color: 'var(--rm-accent)' }} />
              <strong style={{ fontSize: 16 }}>
                {deck.totalCount === 0
                  ? 'No flashcards available yet'
                  : 'All due cards reviewed'}
              </strong>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--rm-muted)', maxWidth: 380 }}>
                {deck.totalCount === 0
                  ? 'Save words with Instant Define or highlight passages in any PDF to build your spaced repetition deck.'
                  : `You completed ${reviewedInSession} review${reviewedInSession === 1 ? '' : 's'} in this session across ${deck.totalCount} total cards.`}
              </p>
              <button
                type="button"
                className="rm-btn rm-btn--primary"
                onClick={() => setOpen(false)}
              >
                Return to Workspace
              </button>
            </div>
          ) : (
            <>
              <div
                className={`rm-flashcard-card ${flipped ? 'is-flipped' : ''}`}
                onClick={() => setFlipped((f) => !f)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFlipped((f) => !f);
                  }
                }}
              >
                <div className="rm-flashcard-card__meta">
                  <span className="rm-badge">
                    {activeCard.sourceKind === 'vocab' ? 'Vocabulary' : 'Highlight'}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--rm-muted)' }}>
                    {activeCard.documentTitle} (p. {activeCard.pageNumber})
                  </span>
                  <button
                    type="button"
                    className="rm-btn rm-btn--sm rm-btn--ghost"
                    style={{ marginLeft: 'auto' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                      if (activeCard.documentId !== activeDocId) {
                        void openDocument(activeCard.documentId, {
                          page: activeCard.pageNumber,
                          highlightId:
                            activeCard.sourceKind === 'highlight'
                              ? activeCard.sourceId
                              : undefined,
                        });
                      } else {
                        jumpToPage(
                          activeCard.pageNumber,
                          activeCard.sourceKind === 'highlight'
                            ? activeCard.sourceId
                            : undefined,
                        );
                      }
                    }}
                  >
                    <BookOpen size={12} />
                    <span>Open Page</span>
                  </button>
                </div>

                <div className="rm-flashcard-card__front">
                  <h3>{activeCard.front}</h3>
                  {activeCard.subtitle && (
                    <span className="rm-mono" style={{ fontSize: 12, color: 'var(--rm-muted)' }}>
                      {activeCard.subtitle}
                    </span>
                  )}
                </div>

                {flipped ? (
                  <div className="rm-flashcard-card__back">
                    <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.55 }}>
                      {activeCard.backPrimary}
                    </p>
                    {activeCard.backSecondary && (
                      <p
                        style={{
                          margin: '8px 0 0',
                          fontSize: 12.5,
                          color: 'var(--rm-muted)',
                          lineHeight: 1.45,
                        }}
                      >
                        {activeCard.backSecondary}
                      </p>
                    )}
                    {activeCard.synonyms.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                        {activeCard.synonyms.slice(0, 6).map((syn) => (
                          <span key={syn} className="rm-badge">
                            {syn}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rm-flashcard-card__hint">
                    <RotateCw size={13} />
                    <span>Click card or press Space to reveal answer</span>
                  </div>
                )}
              </div>

              <div className="rm-flashcard-actions">
                {!flipped ? (
                  <button
                    type="button"
                    className="rm-btn rm-btn--primary"
                    onClick={() => setFlipped(true)}
                  >
                    <span>Show Answer</span>
                    <ArrowRight size={14} />
                  </button>
                ) : (
                  <div className="rm-flashcard-ratings">
                    {RATING_OPTIONS.map((opt) => (
                      <button
                        key={opt.rating}
                        type="button"
                        disabled={busy}
                        className={`rm-btn rm-fc-rate ${opt.toneClass}`}
                        onClick={() => void handleRate(opt.rating)}
                      >
                        <span style={{ fontWeight: 600 }}>{opt.label}</span>
                        <span className="rm-mono" style={{ fontSize: 11, opacity: 0.8 }}>
                          {intervalPreviews[opt.rating]} ({opt.keyHint})
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
