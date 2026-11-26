import React, { useEffect } from 'react';
import { StudyBoard } from './board/StudyBoard.js';
import { CommandPalette } from './components/CommandPalette.js';
import { FlashcardReviewModal } from './components/FlashcardReviewModal.js';
import { InstantDefinePopover } from './components/InstantDefinePopover.js';
import { LibraryView } from './components/LibraryView.js';
import { ReaderView } from './components/ReaderView.js';
import { SettingsModal } from './components/SettingsModal.js';
import { ShortcutSheet } from './components/ShortcutSheet.js';
import { TopTabBar } from './components/TopTabBar.js';
import { configurePdfjsWorker } from './engine/pdfEngine.js';
import { librarySearchIndex } from './engine/searchIndex.js';
import { seedSampleLibraryIfEmpty } from './storage/db.js';
import { ingestFiles } from './storage/ingest.js';
import { consumePendingDropFile } from './storage/opfs.js';
import { getConfiguredSyncServerUrl } from './study/blobSync.js';
import {
  decodeOfflineBoardSnapshot,
  fetchRemoteBoardShare,
} from './study/boardShare.js';
import { useSettingsStore } from './store/useSettingsStore.js';
import { useWorkspaceStore } from './store/useWorkspaceStore.js';

export const App: React.FC = () => {
  const view = useWorkspaceStore((s) => s.view);
  const viewMode = useWorkspaceStore((s) => s.viewMode);
  const boardMode = useWorkspaceStore((s) => s.boardMode);
  const zHoldActive = useWorkspaceStore((s) => s.zHoldActive);
  const zModeActive = useWorkspaceStore((s) => s.zModeActive);
  const zEraseActive = useWorkspaceStore((s) => s.zEraseActive);
  const toasts = useWorkspaceStore((s) => s.toasts);
  const dismissToast = useWorkspaceStore((s) => s.dismissToast);
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const setBoardMode = useWorkspaceStore((s) => s.setBoardMode);
  const sharedBoardSnapshot = useWorkspaceStore((s) => s.sharedBoardSnapshot);
  const setSharedBoardSnapshot = useWorkspaceStore((s) => s.setSharedBoardSnapshot);
  const pushToast = useWorkspaceStore((s) => s.pushToast);
  const bumpLibraryRevision = useWorkspaceStore((s) => s.bumpLibraryRevision);

  const settings = useSettingsStore((s) => s.settings);
  const loadSettings = useSettingsStore((s) => s.loadSettings);

  useEffect(() => {
    configurePdfjsWorker();
    let mounted = true;

    void (async () => {
      await loadSettings();
      await seedSampleLibraryIfEmpty();
      await librarySearchIndex.rebuildFromDb();
      if (!mounted) return;
      bumpLibraryRevision();

      const params = new URLSearchParams(window.location.search);
      const openPending = params.get('open');
      const docParam = params.get('doc');
      const pageParam = params.get('p');
      const hlParam = params.get('hl');
      const boardParam = params.get('board');
      const shareParam = params.get('share');
      const apiParam = params.get('api');
      const hash = window.location.hash;

      if (hash.startsWith('#share-snapshot=')) {
        const decoded = decodeOfflineBoardSnapshot(
          hash.slice('#share-snapshot='.length),
        );
        if (decoded && mounted) {
          setSharedBoardSnapshot(decoded);
        } else if (mounted) {
          pushToast('Invalid offline study board share link');
        }
      } else if (shareParam) {
        const serverUrl = apiParam ?? getConfiguredSyncServerUrl();
        try {
          const snapshot = await fetchRemoteBoardShare(shareParam, serverUrl);
          if (mounted) {
            setSharedBoardSnapshot(snapshot);
          }
        } catch (err) {
          if (mounted) {
            pushToast(
              err instanceof Error ? err.message : 'Unable to load shared study board',
            );
          }
        }
      }

      if (openPending === 'pending') {
        const pendingFile = await consumePendingDropFile();
        if (pendingFile && mounted) {
          const res = await ingestFiles([pendingFile]);
          const target = res.added[0] ?? res.deduplicated[0];
          if (target) {
            await openDocument(target.id);
          }
          bumpLibraryRevision();
        }
      } else if (docParam) {
        const parsedPage = pageParam ? Number.parseInt(pageParam, 10) : undefined;
        await openDocument(docParam, {
          page: Number.isFinite(parsedPage) ? parsedPage : undefined,
          highlightId: hlParam ?? undefined,
        });
      }

      if (boardParam === '1' || boardParam === 'full') {
        setBoardMode('full');
      } else if (boardParam === 'split') {
        setBoardMode('split');
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (view === 'reader') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      const inInput =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const ws = useWorkspaceStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ws.setCommandPaletteOpen(!ws.commandPaletteOpen);
        return;
      }
      if (inInput) return;

      if (e.key === 'Escape') {
        ws.setCommandPaletteOpen(false);
        ws.setSettingsOpen(false);
        ws.setShortcutsOpen(false);
        ws.setFlashcardsOpen(false);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        ws.setShortcutsOpen(!ws.shortcutsOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view]);

  const highlightActive = zHoldActive || zModeActive;
  const isZen = view === 'reader' && viewMode === 'zen';

  return (
    <div
      className={`rm-app ${isZen ? 'is-zen' : ''} ${settings.appearance.compactDensity ? 'is-compact' : ''}`}
      data-highlight-active={highlightActive ? 'true' : 'false'}
      data-erase-active={zEraseActive ? 'true' : 'false'}
    >
      <TopTabBar />

      <main className="rm-workspace">
        {sharedBoardSnapshot ? (
          <StudyBoard
            readOnly
            sharedSnapshot={sharedBoardSnapshot}
            onExitShared={() => {
              setSharedBoardSnapshot(null);
              if (window.location.hash.startsWith('#share-snapshot=')) {
                window.history.replaceState(null, '', window.location.pathname + window.location.search);
              }
            }}
          />
        ) : view === 'library' ? (
          boardMode === 'full' ? (
            <StudyBoard />
          ) : (
            <LibraryView />
          )
        ) : (
          <ReaderView />
        )}
      </main>

      <InstantDefinePopover />
      <CommandPalette />
      <FlashcardReviewModal />
      <SettingsModal />
      <ShortcutSheet />

      {toasts.length > 0 && (
        <div className="rm-toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="rm-toast">
              <span>{t.message}</span>
              {t.actionLabel && t.onAction && (
                <button
                  type="button"
                  className="rm-btn rm-btn--sm"
                  onClick={() => {
                    t.onAction?.();
                    dismissToast(t.id);
                  }}
                >
                  {t.actionLabel}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
