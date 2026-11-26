import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Columns2,
  Download,
  FileText,
  GraduationCap,
  Highlighter,
  Home,
  Palette,
  Search,
  Settings,
} from 'lucide-react';
import type { DocumentRecord } from '@rulmark/shared';
import {
  librarySearchIndex,
  type AnnotationSearchHit,
} from '../engine/searchIndex.js';
import { db } from '../storage/db.js';
import { downloadCollectionPack } from '../study/collectionExport.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

interface PaletteItem {
  id: string;
  group: 'Documents' | 'Annotations' | 'Commands';
  title: string;
  subtitle: string;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const open = useWorkspaceStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const setView = useWorkspaceStore((s) => s.setView);
  const setBoardMode = useWorkspaceStore((s) => s.setBoardMode);
  const boardMode = useWorkspaceStore((s) => s.boardMode);
  const setViewMode = useWorkspaceStore((s) => s.setViewMode);
  const viewMode = useWorkspaceStore((s) => s.viewMode);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const setFlashcardsOpen = useWorkspaceStore((s) => s.setFlashcardsOpen);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const setSelectableTheme = useSettingsStore((s) => s.setSelectableTheme);

  const [query, setQuery] = useState('');
  const [recentDocs, setRecentDocs] = useState<DocumentRecord[]>([]);
  const [annHits, setAnnHits] = useState<AnnotationSearchHit[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [searchMs, setSearchMs] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    void (async () => {
      const docs = await db.documents.filter((d) => d.deletedAt === null).toArray();
      docs.sort((a, b) => (b.lastOpenedAt ?? b.updatedAt).localeCompare(a.lastOpenedAt ?? a.updatedAt));
      setRecentDocs(docs);
      if (librarySearchIndex.documentCount !== docs.length) {
        librarySearchIndex.rebuild(docs);
      }
    })();
  }, [open]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setAnnHits([]);
      return;
    }
    let active = true;
    void librarySearchIndex.searchAnnotations(query, 8).then((hits) => {
      if (active) setAnnHits(hits);
    });
    return () => {
      active = false;
    };
  }, [open, query]);

  const items = useMemo<PaletteItem[]>(() => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const trimmed = query.trim();

    const commands: PaletteItem[] = [
      {
        id: 'cmd-library',
        group: 'Commands',
        title: 'Go to Library',
        subtitle: 'Browse and manage local PDFs',
        run: () => setView('library'),
      },
      {
        id: 'cmd-board',
        group: 'Commands',
        title: boardMode === 'closed' ? 'Open Study Board (Split)' : 'Close Study Board',
        subtitle: 'Rough.js infinite study canvas',
        run: () => setBoardMode(boardMode === 'closed' ? 'split' : 'closed'),
      },
      {
        id: 'cmd-zen',
        group: 'Commands',
        title: viewMode === 'zen' ? 'Exit Zen Mode' : 'Enter Zen Mode',
        subtitle: 'Distraction-free reading',
        run: () => setViewMode(viewMode === 'zen' ? 'continuous' : 'zen'),
      },
      {
        id: 'cmd-theme-paper',
        group: 'Commands',
        title: 'Theme: Light Editorial Paper',
        subtitle: 'Warm stone workspace with #FFFDF9 page',
        run: () => void setSelectableTheme('paper'),
      },
      {
        id: 'cmd-theme-sepia',
        group: 'Commands',
        title: 'Theme: Sepia Study',
        subtitle: 'Soft warm cream paper surface',
        run: () => void setSelectableTheme('sepia'),
      },
      {
        id: 'cmd-theme-ink',
        group: 'Commands',
        title: 'Theme: Smart Dark (Ink)',
        subtitle: 'Hue-preserving dark paper inversion',
        run: () => void setSelectableTheme('ink'),
      },
      {
        id: 'cmd-settings',
        group: 'Commands',
        title: 'Open Settings',
        subtitle: 'Reading, Z-key behavior, shortcuts, sync & backup',
        run: () => setSettingsOpen(true),
      },
      {
        id: 'cmd-flashcards',
        group: 'Commands',
        title: 'Start Spaced Repetition Review',
        subtitle: 'Review due flashcards from vocabulary and highlights',
        run: () => setFlashcardsOpen(true),
      },
      {
        id: 'cmd-export-pack-md',
        group: 'Commands',
        title: 'Export Library Pack (Markdown)',
        subtitle: 'Batch export all documents, notes, and vocabulary',
        run: () =>
          void downloadCollectionPack('all', 'markdown').then((res) =>
            pushToast(`Exported ${res.documentCount} documents to ${res.filename}`),
          ),
      },
      {
        id: 'cmd-export-pack-bib',
        group: 'Commands',
        title: 'Export Library Pack (BibTeX)',
        subtitle: 'Generate .bib citations for all library documents',
        run: () =>
          void downloadCollectionPack('all', 'bibtex').then((res) =>
            pushToast(`Exported ${res.documentCount} citations to ${res.filename}`),
          ),
      },
      {
        id: 'cmd-export-pack-json',
        group: 'Commands',
        title: 'Export Library Pack (JSON)',
        subtitle: 'Structured JSON pack of highlights and vocabulary',
        run: () =>
          void downloadCollectionPack('all', 'json').then((res) =>
            pushToast(`Exported ${res.documentCount} documents to ${res.filename}`),
          ),
      },
    ];

    const docHits = trimmed
      ? librarySearchIndex.searchDocuments(trimmed, 24).map((hit) => ({
          id: `doc-${hit.id}`,
          group: 'Documents' as const,
          title: hit.title,
          subtitle: `${hit.author ?? hit.originalFilename} · ${hit.readingStatus}`,
          run: () => void openDocument(hit.id),
        }))
      : recentDocs.slice(0, 12).map((doc) => ({
          id: `doc-${doc.id}`,
          group: 'Documents' as const,
          title: doc.title,
          subtitle: `p.${doc.lastPage}/${doc.pageCount} · ${doc.originalFilename}`,
          run: () => void openDocument(doc.id),
        }));

    const annItems: PaletteItem[] = annHits.map((hit) => ({
      id: `ann-${hit.kind}-${hit.id}`,
      group: 'Annotations',
      title: hit.snippet.slice(0, 90),
      subtitle: `${hit.kind} · p.${hit.pageNumber}`,
      run: () =>
        void openDocument(hit.documentId, {
          page: hit.pageNumber,
          highlightId: hit.kind === 'highlight' ? hit.id : undefined,
        }),
    }));

    const filteredCommands = trimmed
      ? commands.filter(
          (c) =>
            c.title.toLowerCase().includes(trimmed.toLowerCase()) ||
            c.subtitle.toLowerCase().includes(trimmed.toLowerCase()),
        )
      : commands;

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    setSearchMs(elapsed);

    return [...docHits, ...annItems, ...filteredCommands];
  }, [
    query,
    recentDocs,
    annHits,
    boardMode,
    viewMode,
    openDocument,
    setView,
    setBoardMode,
    setViewMode,
    setSelectableTheme,
    setSettingsOpen,
    setFlashcardsOpen,
    pushToast,
  ]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[selectedIndex];
      if (target) {
        setOpen(false);
        target.run();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="rm-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="rm-modal rm-modal--narrow"
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 14px',
            borderBottom: '1px solid var(--rm-border)',
          }}
        >
          <Search size={15} style={{ color: 'var(--rm-muted)' }} />
          <input
            type="text"
            autoFocus
            className="rm-input"
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              padding: '4px 0',
              fontSize: 14,
            }}
            placeholder={`Switch across ${recentDocs.length} local PDFs, highlights, or commands...`}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
          />
          <span className="rm-badge">{searchMs.toFixed(1)} ms</span>
        </div>

        <div style={{ maxHeight: '58vh', overflowY: 'auto', padding: 8 }}>
          {items.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--rm-muted)', fontSize: 13 }}>
              No matching PDFs, annotations, or commands.
            </div>
          ) : (
            items.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              const Icon =
                item.group === 'Documents'
                  ? BookOpen
                  : item.group === 'Annotations'
                    ? Highlighter
                    : item.id.includes('theme')
                      ? Palette
                      : item.id.includes('board')
                        ? Columns2
                        : item.id.includes('settings')
                          ? Settings
                          : item.id.includes('flashcards')
                            ? GraduationCap
                            : item.id.includes('export-pack')
                              ? Download
                              : item.id.includes('library')
                                ? Home
                                : FileText;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    item.run();
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 7,
                    border: 'none',
                    background: isSelected ? 'var(--rm-surface)' : 'transparent',
                    color: 'var(--rm-ink)',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <Icon size={14} style={{ flexShrink: 0, color: 'var(--rm-muted)' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.title}
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--rm-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.subtitle}
                    </div>
                  </div>
                  <span className="rm-chip">{item.group}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
