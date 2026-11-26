import React, { useMemo, useState } from 'react';
import { Download, RotateCw, Send, Trash2, Volume2 } from 'lucide-react';
import type { MasteryLevel, VocabEntryRecord } from '@rulmark/shared';
import { exportVocabAnkiTsv } from '../highlighting/geometry.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const MASTERY_NEXT: Record<MasteryLevel, MasteryLevel> = {
  new: 'learning',
  learning: 'mastered',
  mastered: 'new',
};

export const VocabSidebar: React.FC = () => {
  const activeDoc = useWorkspaceStore((s) => s.activeDoc);
  const vocabEntries = useWorkspaceStore((s) => s.vocabEntries);
  const updateVocabEntry = useWorkspaceStore((s) => s.updateVocabEntry);
  const deleteVocabEntry = useWorkspaceStore((s) => s.deleteVocabEntry);
  const jumpToPage = useWorkspaceStore((s) => s.jumpToPage);
  const sendToStudyBoard = useWorkspaceStore((s) => s.sendToStudyBoard);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const [filterMastery, setFilterMastery] = useState<MasteryLevel | 'all'>('all');
  const [quizMode, setQuizMode] = useState(false);
  const [quizIdx, setQuizIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const filtered = useMemo(() => {
    return vocabEntries
      .filter((v) => v.deletedAt === null)
      .filter((v) => (filterMastery === 'all' ? true : v.masteryLevel === filterMastery))
      .slice()
      .sort((a, b) => a.pageNumber - b.pageNumber || a.term.localeCompare(b.term));
  }, [vocabEntries, filterMastery]);

  const quizDeck = useMemo(() => {
    const nonMastered = filtered.filter((v) => v.masteryLevel !== 'mastered');
    return nonMastered.length > 0 ? nonMastered : filtered;
  }, [filtered]);

  const activeCard: VocabEntryRecord | undefined = quizDeck[quizIdx % Math.max(1, quizDeck.length)];

  const speak = (term: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(term));
  };

  const handleExportAnki = () => {
    const tsv = exportVocabAnkiTsv(vocabEntries, activeDoc?.title ?? '');
    downloadText(
      `${activeDoc?.title ?? 'rulmark'}-vocab-anki.tsv`,
      tsv,
      'text/tab-separated-values;charset=utf-8',
    );
    pushToast('Exported Anki TSV deck');
  };

  const handleExportMarkdown = () => {
    const lines = [
      `# Vocabulary: ${activeDoc?.title ?? 'Book'}`,
      '',
      ...filtered.map(
        (v) =>
          `- **${v.term}** (${v.partOfSpeech ?? 'term'}, p. ${v.pageNumber}) [${v.masteryLevel}]: ${v.concise}${v.userNote ? `\n  - Note: ${v.userNote}` : ''}`,
      ),
    ];
    downloadText(
      `${activeDoc?.title ?? 'rulmark'}-vocab.md`,
      lines.join('\n'),
      'text/markdown;charset=utf-8',
    );
    pushToast('Exported Vocabulary Markdown');
  };

  return (
    <div className="rm-sidebar__content" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <button
          type="button"
          className={`rm-btn rm-btn--sm ${quizMode ? 'rm-btn--active' : ''}`}
          onClick={() => {
            setQuizMode((v) => !v);
            setFlipped(false);
            setQuizIdx(0);
          }}
          disabled={filtered.length === 0}
        >
          <RotateCw size={12} />
          <span>{quizMode ? 'Exit Self-Test' : 'Flashcards'}</span>
        </button>

        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="rm-btn rm-btn--sm"
            onClick={handleExportMarkdown}
            disabled={filtered.length === 0}
            title="Export Vocabulary Markdown"
          >
            <Download size={12} />
            <span>MD</span>
          </button>
          <button
            type="button"
            className="rm-btn rm-btn--sm"
            onClick={handleExportAnki}
            disabled={filtered.length === 0}
            title="Export Anki TSV"
          >
            <span>Anki</span>
          </button>
        </div>
      </div>

      <div className="rm-seg" role="group" aria-label="Filter vocabulary mastery">
        {(
          [
            ['all', 'All'],
            ['new', 'New'],
            ['learning', 'Learning'],
            ['mastered', 'Mastered'],
          ] as Array<[MasteryLevel | 'all', string]>
        ).map(([lvl, label]) => (
          <button
            key={lvl}
            type="button"
            className={`rm-seg__btn ${filterMastery === lvl ? 'is-active' : ''}`}
            onClick={() => setFilterMastery(lvl)}
          >
            {label}
          </button>
        ))}
      </div>

      {quizMode && activeCard ? (
        <div
          style={{
            border: '1px solid var(--rm-border-strong)',
            borderRadius: 10,
            padding: 14,
            background: 'var(--rm-paper)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--rm-muted)' }}>
            <span>
              Card {(quizIdx % quizDeck.length) + 1} of {quizDeck.length}
            </span>
            <span className="rm-chip">{activeCard.masteryLevel}</span>
          </div>

          <div style={{ fontSize: 18, fontWeight: 600, fontFamily: 'var(--rm-font-display)' }}>
            {activeCard.term}
          </div>

          {!flipped ? (
            <button
              type="button"
              className="rm-btn rm-btn--primary"
              onClick={() => setFlipped(true)}
            >
              Reveal Meaning
            </button>
          ) : (
            <>
              <p style={{ margin: 0, fontSize: 13 }}>{activeCard.concise}</p>
              {activeCard.userNote && (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--rm-muted)' }}>
                  Note: {activeCard.userNote}
                </p>
              )}
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                {(['new', 'learning', 'mastered'] as MasteryLevel[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`rm-btn rm-btn--sm ${activeCard.masteryLevel === lvl ? 'rm-btn--active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      void updateVocabEntry(activeCard.id, { masteryLevel: lvl });
                      setFlipped(false);
                      setQuizIdx((i) => i + 1);
                    }}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <p style={{ fontSize: 12.5, color: 'var(--rm-muted)' }}>
          Select any unfamiliar word in the PDF and press <kbd className="rm-kbd">D</kbd> or save from Instant Define to build this book's vocabulary deck.
        </p>
      ) : (
        filtered.map((entry) => (
          <div
            key={entry.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(
                'application/x-rulmark-item',
                JSON.stringify({
                  kind: 'vocab_card',
                  title: entry.term,
                  quote: entry.concise,
                  note: entry.userNote ?? undefined,
                  colorPresetId: 'sage',
                  sourceDocId: entry.documentId,
                  sourcePage: entry.pageNumber,
                }),
              );
            }}
            style={{
              border: '1px solid var(--rm-border)',
              borderRadius: 8,
              padding: 9,
              background: 'var(--rm-paper)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <strong style={{ fontSize: 13.5 }}>{entry.term}</strong>
              <button
                type="button"
                className="rm-tab__action"
                onClick={() => speak(entry.term)}
                title="Pronounce"
              >
                <Volume2 size={12} />
              </button>
              <button
                type="button"
                className="rm-chip"
                onClick={() => jumpToPage(entry.pageNumber)}
              >
                p.{entry.pageNumber}
              </button>
              <button
                type="button"
                className="rm-chip rm-chip--accent"
                style={{ marginLeft: 'auto', cursor: 'pointer' }}
                onClick={() =>
                  void updateVocabEntry(entry.id, {
                    masteryLevel: MASTERY_NEXT[entry.masteryLevel],
                  })
                }
                title="Cycle mastery level"
              >
                {entry.masteryLevel}
              </button>
            </div>

            <div style={{ fontSize: 12.5, lineHeight: 1.4 }}>{entry.concise}</div>

            <input
              type="text"
              className="rm-input"
              style={{ fontSize: 11.5, padding: '4px 7px' }}
              placeholder="Personal mnemonic or context note..."
              defaultValue={entry.userNote ?? ''}
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next !== (entry.userNote ?? '')) {
                  void updateVocabEntry(entry.id, { userNote: next || null });
                }
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
              <button
                type="button"
                className="rm-btn rm-btn--sm rm-btn--ghost"
                onClick={() =>
                  void sendToStudyBoard({
                    kind: 'vocab_card',
                    title: entry.term,
                    quote: entry.concise,
                    note: entry.userNote ?? undefined,
                    colorPresetId: 'sage',
                    sourceDocId: entry.documentId,
                    sourcePage: entry.pageNumber,
                  })
                }
              >
                <Send size={11} />
                <span>Board</span>
              </button>
              <button
                type="button"
                className="rm-tab__action"
                onClick={() => void deleteVocabEntry(entry.id)}
                title="Remove from vocab deck"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
};
