import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Columns2,
  GraduationCap,
  HelpCircle,
  Home,
  PenTool,
  Pin,
  PinOff,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { db } from '../storage/db.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

export const TopTabBar: React.FC = () => {
  const view = useWorkspaceStore((s) => s.view);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeDocId = useWorkspaceStore((s) => s.activeDocId);
  const boardMode = useWorkspaceStore((s) => s.boardMode);
  const inkTool = useWorkspaceStore((s) => s.inkTool);
  const setView = useWorkspaceStore((s) => s.setView);
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const togglePinTab = useWorkspaceStore((s) => s.togglePinTab);
  const setBoardMode = useWorkspaceStore((s) => s.setBoardMode);
  const setInkTool = useWorkspaceStore((s) => s.setInkTool);
  const setZState = useWorkspaceStore((s) => s.setZState);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const setShortcutsOpen = useWorkspaceStore((s) => s.setShortcutsOpen);
  const setFlashcardsOpen = useWorkspaceStore((s) => s.setFlashcardsOpen);
  const flashcardsOpen = useWorkspaceStore((s) => s.flashcardsOpen);
  const libraryRevision = useWorkspaceStore((s) => s.libraryRevision);
  const [dueCount, setDueCount] = useState(0);

  useEffect(() => {
    let active = true;
    const nowIso = new Date().toISOString();
    void Promise.all([
      db.vocab_entries.filter((v) => v.deletedAt === null).count(),
      db.highlights
        .filter((h) => h.deletedAt === null && Boolean(h.textAnchor?.exactQuote || h.noteMarkdown))
        .count(),
      db.flashcard_reviews.filter((r) => r.deletedAt === null && r.dueAt > nowIso).count(),
    ])
      .then(([vocabCount, hlCount, futureCount]) => {
        if (active) {
          setDueCount(Math.max(0, vocabCount + hlCount - futureCount));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [libraryRevision, flashcardsOpen]);

  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const instantDefineEnabled = settings.highlighting.instantDefineEnabled;

  const toggleInstantDefine = () => {
    void updateSettings((prev) => ({
      ...prev,
      highlighting: {
        ...prev.highlighting,
        instantDefineEnabled: !prev.highlighting.instantDefineEnabled,
      },
    }));
  };

  const cycleBoardMode = () => {
    if (boardMode === 'closed') {
      setBoardMode('split');
    } else if (boardMode === 'split') {
      setBoardMode('full');
    } else {
      setBoardMode('closed');
    }
  };

  return (
    <header className="rm-topbar" role="banner">
      <button
        type="button"
        className="rm-brand"
        onClick={() => setView('library')}
        title="Rulmark Library"
      >
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2" y="3.5" width="16" height="3.2" rx="1.6" fill="currentColor" />
          <rect x="2" y="8.4" width="11.6" height="3.2" rx="1.6" fill="#d4941e" />
          <rect x="2" y="13.3" width="7.2" height="3.2" rx="1.6" fill="#3d8a5e" />
        </svg>
        <span>Rulmark</span>
      </button>

      <button
        type="button"
        className={`rm-btn rm-btn--sm rm-topbar__library-btn ${view === 'library' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
        onClick={() => setView('library')}
        title="Library Home"
        aria-label="Library Home"
      >
        <Home size={14} />
        <span className="rm-topbar__label">Library</span>
      </button>

      <div className="rm-tabs" role="tablist" aria-label="Open documents">
        {tabs.map((tab) => {
          const isActive = view === 'reader' && activeDocId === tab.docId;
          return (
            <div
              key={tab.docId}
              role="tab"
              aria-selected={isActive}
              className={`rm-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => void openDocument(tab.docId)}
              title={tab.title}
            >
              <BookOpen size={13} style={{ flexShrink: 0 }} />
              <span className="rm-tab__title">{tab.title}</span>
              <button
                type="button"
                className="rm-tab__action"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePinTab(tab.docId);
                }}
                title={tab.isPinned ? 'Unpin tab' : 'Pin tab'}
                aria-label={tab.isPinned ? 'Unpin tab' : 'Pin tab'}
              >
                {tab.isPinned ? <Pin size={11} /> : <PinOff size={11} />}
              </button>
              <button
                type="button"
                className="rm-tab__action"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.docId);
                }}
                title="Close tab"
                aria-label={`Close ${tab.title}`}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="rm-topbar__actions">
        <button
          type="button"
          className="rm-btn rm-btn--sm"
          onClick={() => setCommandPaletteOpen(true)}
          title="Quick Switcher (Ctrl+K)"
          aria-label="Quick Switcher (Ctrl+K)"
        >
          <Search size={13} />
          <span className="rm-topbar__label">Switch</span>
          <kbd className="rm-kbd">Ctrl+K</kbd>
        </button>

        <button
          type="button"
          className={`rm-btn rm-btn--sm ${instantDefineEnabled ? 'rm-btn--active' : ''}`}
          onClick={toggleInstantDefine}
          aria-pressed={instantDefineEnabled}
          title="Toggle Instant Define [D]"
          aria-label="Toggle Instant Define [D]"
        >
          <Sparkles size={13} />
          <span className="rm-topbar__label">Define</span>
          <kbd className="rm-kbd">D</kbd>
        </button>

        {view === 'reader' && (
          <button
            type="button"
            className={`rm-btn rm-btn--sm ${inkTool !== 'none' ? 'rm-btn--active' : ''}`}
            onClick={() => {
              const enteringInk = inkTool === 'none';
              if (enteringInk) {
                setZState({
                  zModeActive: false,
                  zHoldActive: false,
                  zEraseActive: false,
                  zAreaActive: false,
                });
              }
              setInkTool(enteringInk ? 'freehand' : 'none');
            }}
            aria-pressed={inkTool !== 'none'}
            title="Toggle Page Ink Drawing [I]"
            aria-label="Toggle Page Ink Drawing [I]"
          >
            <PenTool size={13} />
            <span className="rm-topbar__label">Draw</span>
            <kbd className="rm-kbd">I</kbd>
          </button>
        )}

        <button
          type="button"
          className={`rm-btn rm-btn--sm ${boardMode !== 'closed' ? 'rm-btn--active' : ''}`}
          onClick={cycleBoardMode}
          aria-pressed={boardMode !== 'closed'}
          title="Cycle Study Board (Split / Full / Closed) [W]"
          aria-label="Cycle Study Board (Split / Full / Closed) [W]"
        >
          <Columns2 size={13} />
          <span className="rm-topbar__label">
            {boardMode === 'split'
              ? 'Board: Split'
              : boardMode === 'full'
                ? 'Board: Full'
                : 'Study Board'}
          </span>
          <kbd className="rm-kbd">W</kbd>
        </button>

        <button
          type="button"
          className={`rm-btn rm-btn--sm ${flashcardsOpen ? 'rm-btn--active' : ''}`}
          onClick={() => setFlashcardsOpen(true)}
          title="Spaced Repetition Flashcard Review"
          aria-label="Spaced Repetition Flashcard Review"
        >
          <GraduationCap size={13} />
          <span className="rm-topbar__label">Review</span>
          {dueCount > 0 && <span className="rm-badge">{dueCount}</span>}
        </button>

        <span className="rm-toolbar-sep" aria-hidden="true" />

        <button
          type="button"
          className="rm-btn rm-btn--icon rm-btn--ghost"
          onClick={() => setSettingsOpen(true)}
          title="Settings"
          aria-label="Open Settings"
        >
          <Settings size={15} />
        </button>

        <button
          type="button"
          className="rm-btn rm-btn--icon rm-btn--ghost rm-topbar__shortcuts-btn"
          onClick={() => setShortcutsOpen(true)}
          title="Keyboard Shortcuts (?)"
          aria-label="Keyboard Shortcuts"
        >
          <HelpCircle size={15} />
        </button>
      </div>
    </header>
  );
};
