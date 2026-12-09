import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookmarkPlus, Send, Volume2, X } from 'lucide-react';
import type { DefineDepth } from '@rulmark/shared';
import { formatMeaningForDepth } from '../study/defineEngine.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const InstantDefinePopover: React.FC = () => {
  const definePopover = useWorkspaceStore((s) => s.definePopover);
  const closeDefinePopover = useWorkspaceStore((s) => s.closeDefinePopover);
  const saveDefineToVocab = useWorkspaceStore((s) => s.saveDefineToVocab);
  const sendToStudyBoard = useWorkspaceStore((s) => s.sendToStudyBoard);
  const activeDoc = useWorkspaceStore((s) => s.activeDoc);

  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const depth = settings.highlighting.defineDepth;

  const popoverRef = useRef<HTMLElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState(260);

  useLayoutEffect(() => {
    if (!definePopover || !popoverRef.current) return;
    const h = popoverRef.current.offsetHeight;
    if (h > 0 && Math.abs(h - measuredHeight) > 2) {
      setMeasuredHeight(h);
    }
  }, [definePopover, depth, measuredHeight]);

  useEffect(() => {
    if (!definePopover) return;
    const onOutsidePointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !popoverRef.current?.contains(e.target)) {
        closeDefinePopover();
      }
    };
    document.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    };
  }, [definePopover !== null, closeDefinePopover]);

  if (!definePopover) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const width = Math.min(356, vw - 24);
  const clearance = 16;
  const popH = measuredHeight;

  const stageEl =
    typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>(
          `.rm-page-stage[data-page-number="${definePopover.pageNumber}"]`,
        )
      : null;
  const stageBox = stageEl?.getBoundingClientRect() ?? null;

  let left: number;
  let top: number;

  if (stageBox && stageBox.right + clearance + width <= vw - 12) {
    left = stageBox.right + clearance;
    top = clamp(definePopover.anchorY - 36, 56, Math.max(56, vh - popH - 12));
  } else if (stageBox && stageBox.left - clearance - width >= 12) {
    left = stageBox.left - clearance - width;
    top = clamp(definePopover.anchorY - 36, 56, Math.max(56, vh - popH - 12));
  } else if (definePopover.anchorY + clearance + popH <= vh - 12) {
    left = clamp(definePopover.anchorX - width / 2, 12, Math.max(12, vw - width - 12));
    top = Math.max(56, definePopover.anchorY + clearance);
  } else if (definePopover.anchorY - 40 - popH >= 52) {
    left = clamp(definePopover.anchorX - width / 2, 12, Math.max(12, vw - width - 12));
    top = definePopover.anchorY - 40 - popH;
  } else {
    left =
      definePopover.anchorX < vw / 2
        ? Math.min(Math.max(12, vw - width - 12), definePopover.anchorX + 36)
        : Math.max(12, definePopover.anchorX - width - 36);
    top = clamp(definePopover.anchorY - popH / 2, 52, Math.max(52, vh - popH - 12));
  }

  const setDepth = (nextDepth: DefineDepth) => {
    void updateSettings((prev) => ({
      ...prev,
      highlighting: {
        ...prev.highlighting,
        defineDepth: nextDepth,
      },
    }));
  };

  const speakTerm = (word: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(word);
    utter.lang = 'en-US';
    window.speechSynthesis.speak(utter);
  };

  const res = definePopover.result;
  const sourceLabel =
    res?.source === 'core'
      ? 'local'
      : res?.source === 'dictionaryapi'
        ? 'web'
        : res?.source === 'wikipedia'
          ? 'wiki'
          : 'cached';

  return (
    <aside
      ref={popoverRef}
      className="rm-popover"
      style={{ left, top, width, maxHeight: Math.max(200, vh - 72), overflowY: 'auto' }}
      role="dialog"
      aria-label={`Definition for ${definePopover.term}`}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <strong style={{ fontSize: 15, fontFamily: 'var(--rm-font-display)' }}>
          {definePopover.term}
        </strong>
        {res?.phonetic && (
          <span className="rm-mono" style={{ fontSize: 11.5, color: 'var(--rm-muted)' }}>
            {res.phonetic}
          </span>
        )}
        {res && (
          <button
            type="button"
            className="rm-tab__action"
            onClick={() => speakTerm(res.term)}
            title="Pronounce term"
            aria-label="Pronounce term"
          >
            <Volume2 size={14} />
          </button>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
          {res && (
            <span className="rm-badge">
              {res.latencyMs.toFixed(1)} ms · {sourceLabel}
            </span>
          )}
          <button
            type="button"
            className="rm-tab__action"
            onClick={closeDefinePopover}
            aria-label="Close definition"
          >
            <X size={14} />
          </button>
        </span>
      </div>

      <div className="rm-seg" style={{ marginBottom: 10 }} role="group" aria-label="Definition depth">
        {(
          [
            ['one_word', 'One-Word'],
            ['concise', 'Concise'],
            ['comprehensive', 'Comprehensive'],
          ] as Array<[DefineDepth, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`rm-seg__btn ${depth === key ? 'is-active' : ''}`}
            onClick={() => setDepth(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {definePopover.loading && (
        <p style={{ margin: '8px 0', fontSize: 12.5, color: 'var(--rm-muted)' }}>
          Looking up...
        </p>
      )}

      {!definePopover.loading && !res && (
        <p style={{ margin: '8px 0', fontSize: 12.5, color: 'var(--rm-muted)' }}>
          {definePopover.error ?? 'Not in offline lexicon (connect online for full lookup)'}
        </p>
      )}

      {res && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {res.partOfSpeech && (
            <div className="rm-mono" style={{ fontSize: 11, color: 'var(--rm-muted)' }}>
              {res.partOfSpeech} (lemma: {res.lemma})
            </div>
          )}

          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
            {formatMeaningForDepth(res, depth)}
          </p>

          {res.example && depth !== 'one_word' && (
            <p
              style={{
                margin: 0,
                fontSize: 12,
                color: 'var(--rm-muted)',
                fontStyle: 'italic',
                borderLeft: '2px solid var(--rm-border-strong)',
                paddingLeft: 8,
              }}
            >
              "{res.example}"
            </p>
          )}

          {res.synonyms.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {res.synonyms.slice(0, 5).map((syn) => (
                <span key={syn} className="rm-chip">
                  {syn}
                </span>
              ))}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginTop: 4,
              paddingTop: 8,
              borderTop: '1px solid var(--rm-border)',
            }}
          >
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--primary"
              onClick={() => void saveDefineToVocab(res, definePopover.pageNumber)}
            >
              <BookmarkPlus size={13} />
              <span>Save to Vocab</span>
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--sm"
              onClick={() =>
                void sendToStudyBoard({
                  kind: 'vocab_card',
                  title: res.term,
                  quote: res.concise,
                  note: res.example ?? undefined,
                  colorPresetId: 'sage',
                  sourceDocId: activeDoc?.id,
                  sourcePage: definePopover.pageNumber,
                })
              }
            >
              <Send size={13} />
              <span>Send to Board</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
