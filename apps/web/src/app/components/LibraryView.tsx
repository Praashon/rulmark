import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Download,
  FileText,
  FolderOpen,
  FolderSync,
  Grid2x2,
  HardDrive,
  Info,
  List,
  Pin,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CollectionRecord,
  DocumentCollectionRecord,
  DocumentRecord,
  ReadingStatus,
} from '@rulmark/shared';
import { librarySearchIndex } from '../engine/searchIndex.js';
import { db, enqueueSyncMutation, seedSampleLibraryIfEmpty, type FolderMountRecord } from '../storage/db.js';
import {
  ingestFiles,
  mountLibraryFolder,
  reconnectMountPermission,
  rescanMount,
} from '../storage/ingest.js';
import {
  getStorageUsage,
  readThumbBlobUrl,
  requestPersistentStorage,
  type StorageUsageSummary,
} from '../storage/opfs.js';
import {
  downloadCollectionPack,
  type CollectionExportFormat,
} from '../study/collectionExport.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

type LibraryLayout = 'grid' | 'list' | 'table';
type LibrarySort = 'recent' | 'title' | 'pages' | 'size';
type StatusFilter = 'all' | 'pinned' | ReadingStatus;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const DocThumbnail: React.FC<{ docId: string; title: string }> = ({ docId, title }) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    void readThumbBlobUrl(docId).then((url) => {
      if (!active) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      createdUrl = url;
      setThumbUrl(url);
    });
    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [docId]);

  if (thumbUrl) {
    return <img src={thumbUrl} alt={title} loading="lazy" />;
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        color: 'var(--rm-muted)',
        padding: 12,
        textAlign: 'center',
      }}
    >
      <FileText size={26} strokeWidth={1.5} />
      <span className="rm-mono" style={{ fontSize: 10.5 }}>
        PDF
      </span>
    </div>
  );
};

export const LibraryView: React.FC = () => {
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const pushToast = useWorkspaceStore((s) => s.pushToast);
  const syncDocumentMetadata = useWorkspaceStore((s) => s.syncDocumentMetadata);
  const libraryRevision = useWorkspaceStore((s) => s.libraryRevision);
  const settings = useSettingsStore((s) => s.settings);

  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [collections, setCollections] = useState<CollectionRecord[]>([]);
  const [docCollections, setDocCollections] = useState<DocumentCollectionRecord[]>([]);
  const [mounts, setMounts] = useState<FolderMountRecord[]>([]);
  const [storageUsage, setStorageUsage] = useState<StorageUsageSummary | null>(null);
  const [showPersistInfo, setShowPersistInfo] = useState(false);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [layout, setLayout] = useState<LibraryLayout>('grid');
  const [sortBy, setSortBy] = useState<LibrarySort>('recent');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [creatingCollection, setCreatingCollection] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 960,
  );
  const [mobileRailOpen, setMobileRailOpen] = useState(false);

  const refreshLibrary = useCallback(async () => {
    const [allDocs, allCollections, allLinks, allMounts, usage] = await Promise.all([
      db.documents.filter((d) => d.deletedAt === null).toArray(),
      db.collections.filter((c) => c.deletedAt === null).toArray(),
      db.document_collections.filter((l) => l.deletedAt === null).toArray(),
      db.folder_mounts.toArray(),
      getStorageUsage(),
    ]);
    allCollections.sort((a, b) => a.sortOrder - b.sortOrder);
    setDocs(allDocs);
    setCollections(allCollections);
    setDocCollections(allLinks);
    setMounts(allMounts);
    setStorageUsage(usage);
    librarySearchIndex.rebuild(allDocs);
  }, []);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      await seedSampleLibraryIfEmpty();
      if (mounted) {
        await refreshLibrary();
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshLibrary, libraryRevision]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const collectionDocIds = useMemo(() => {
    if (!selectedCollectionId) return null;
    const setIds = new Set<string>();
    for (const link of docCollections) {
      if (link.collectionId === selectedCollectionId) {
        setIds.add(link.documentId);
      }
    }
    return setIds;
  }, [selectedCollectionId, docCollections]);

  const filteredDocs = useMemo(() => {
    let list = docs;

    if (query.trim().length > 0) {
      const hits = librarySearchIndex.searchDocuments(query, 2000);
      const hitOrder = new Map(hits.map((h, i) => [h.id, i]));
      const needle = query.trim().toLowerCase();
      list = list.filter(
        (d) =>
          hitOrder.has(d.id) ||
          d.title.toLowerCase().includes(needle) ||
          d.originalFilename.toLowerCase().includes(needle) ||
          (d.author ?? '').toLowerCase().includes(needle) ||
          d.tags.some((t) => t.toLowerCase().includes(needle)),
      );
    }

    if (statusFilter === 'pinned') {
      list = list.filter((d) => d.isPinned);
    } else if (statusFilter !== 'all') {
      list = list.filter((d) => d.readingStatus === statusFilter);
    }

    if (collectionDocIds) {
      list = list.filter((d) => collectionDocIds.has(d.id));
    }

    const sorted = list.slice();
    sorted.sort((a, b) => {
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      if (sortBy === 'pages') {
        return b.pageCount - a.pageCount;
      }
      if (sortBy === 'size') {
        return b.fileSizeBytes - a.fileSizeBytes;
      }
      const aTime = a.lastOpenedAt ?? a.updatedAt;
      const bTime = b.lastOpenedAt ?? b.updatedAt;
      return bTime.localeCompare(aTime);
    });

    return sorted;
  }, [docs, query, statusFilter, collectionDocIds, sortBy]);

  const columns = useMemo(() => {
    if (layout !== 'grid') return 1;
    return Math.max(1, Math.floor((containerWidth - 12) / 228));
  }, [layout, containerWidth]);

  const rowCount = useMemo(() => {
    if (layout === 'grid') {
      return Math.ceil(filteredDocs.length / columns);
    }
    return filteredDocs.length;
  }, [filteredDocs.length, columns, layout]);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (layout === 'grid' ? 248 : layout === 'list' ? 56 : 38),
    overscan: 6,
  });

  const handleIngest = async (files: FileList | File[]) => {
    const res = await ingestFiles(files, {
      collectionId: selectedCollectionId ?? undefined,
      onPass2Progress: (_completed, _total, updatedDoc) => {
        syncDocumentMetadata(updatedDoc.id, {
          pageCount: updatedDoc.pageCount,
          title: updatedDoc.title,
          author: updatedDoc.author,
        });
      },
    });
    await refreshLibrary();
    if (res.added.length > 0) {
      pushToast(
        `Added ${res.added.length} PDF${res.added.length === 1 ? '' : 's'} (${res.pass1Ms.toFixed(0)} ms)`,
      );
      if (res.added.length === 1) {
        void openDocument(res.added[0]!.id);
      }
    } else if (res.deduplicated.length > 0) {
      pushToast(`Already in library (${res.deduplicated.length} deduplicated)`);
      if (res.deduplicated.length === 1) {
        void openDocument(res.deduplicated[0]!.id);
      }
    } else if (res.skipped.length > 0) {
      pushToast(`Skipped non-PDF files: ${res.skipped.join(', ')}`);
    }
    void res.backgroundPromise.then(() => refreshLibrary());
  };

  const handleMountFolder = async () => {
    try {
      const { mount, ingest } = await mountLibraryFolder();
      await refreshLibrary();
      pushToast(`Mounted "${mount.name}" (${ingest.added.length} PDFs added)`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Folder mounting is unavailable in this browser');
    }
  };

  const handleReconnectMount = async (mount: FolderMountRecord) => {
    try {
      const state = await reconnectMountPermission(mount.id);
      await refreshLibrary();
      pushToast(
        state === 'granted'
          ? `Reconnected folder "${mount.name}"`
          : `Permission ${state} for "${mount.name}"`,
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to reconnect folder');
    }
  };

  const handleRescanMount = async (mount: FolderMountRecord) => {
    try {
      const ingest = await rescanMount(mount.id);
      await refreshLibrary();
      pushToast(`Rescanned "${mount.name}": ${ingest.added.length} new PDFs`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Rescan failed');
    }
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCollectionName.trim();
    if (!name) return;
    const now = new Date().toISOString();
    const record: CollectionRecord = {
      id: createId('col'),
      userId: null,
      name,
      description: null,
      colorHex: '#2456d6',
      sortOrder: collections.length,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncVersion: 0,
    };
    await db.collections.put(record);
    await enqueueSyncMutation(
      'collection',
      record.id,
      'upsert',
      record as unknown as Record<string, unknown>,
      0,
    );
    setNewCollectionName('');
    setCreatingCollection(false);
    await refreshLibrary();
  };

  const handleDeleteDoc = async (e: React.MouseEvent, doc: DocumentRecord) => {
    e.stopPropagation();
    if (
      settings.libraryPerformance.confirmBeforeDelete &&
      !window.confirm(`Remove "${doc.title}" from Rulmark library?`)
    ) {
      return;
    }
    const now = new Date().toISOString();
    await db.documents.put({ ...doc, deletedAt: now, updatedAt: now });
    await enqueueSyncMutation('document', doc.id, 'delete', null, doc.syncVersion);
    await refreshLibrary();
    pushToast(`Removed "${doc.title}"`);
  };

  const handleCycleStatus = async (e: React.MouseEvent, doc: DocumentRecord) => {
    e.stopPropagation();
    const order: ReadingStatus[] = ['unread', 'reading', 'completed'];
    const idx = order.indexOf(doc.readingStatus);
    const nextStatus = order[(idx + 1) % order.length] ?? 'reading';
    const nextDoc: DocumentRecord = {
      ...doc,
      readingStatus: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    await db.documents.put(nextDoc);
    await enqueueSyncMutation(
      'document',
      nextDoc.id,
      'upsert',
      nextDoc as unknown as Record<string, unknown>,
      nextDoc.syncVersion,
    );
    await refreshLibrary();
  };

  const handleRequestPersist = async () => {
    const granted = await requestPersistentStorage();
    const usage = await getStorageUsage();
    setStorageUsage(usage);
    if (granted) {
      pushToast('Persistent storage enabled: browser will not auto-clear local data');
    } else {
      setShowPersistInfo(true);
      pushToast('Your data is still saved locally. Bookmark this site in Chrome/Edge to lock eviction protection.');
    }
  };

  const disconnectedMounts = mounts.filter((m) => m.permissionState !== 'granted');
  const supportsDirectoryPicker =
    typeof window !== 'undefined' && 'showDirectoryPicker' in window;

  return (
    <section
      className="rm-library"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files.length > 0) {
          void handleIngest(e.dataTransfer.files);
        }
      }}
    >
      {mobileRailOpen && (
        <div
          className="rm-mobile-backdrop rm-library__backdrop"
          onClick={() => setMobileRailOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`rm-library__rail ${mobileRailOpen ? 'is-open' : ''}`}
        aria-label="Library collections and status"
      >
        <div className="rm-library__rail-mobile-head">
          <strong style={{ fontSize: 13.5, fontFamily: 'var(--rm-font-display)' }}>
            Filters &amp; Collections
          </strong>
          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            onClick={() => setMobileRailOpen(false)}
            aria-label="Close filters"
          >
            <X size={15} />
          </button>
        </div>

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--rm-muted)', marginBottom: 6 }}>
            READING STATUS
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {(
              [
                ['all', `All PDFs (${docs.length})`],
                ['pinned', `Pinned (${docs.filter((d) => d.isPinned).length})`],
                ['unread', `Unread (${docs.filter((d) => d.readingStatus === 'unread').length})`],
                ['reading', `Reading (${docs.filter((d) => d.readingStatus === 'reading').length})`],
                ['completed', `Completed (${docs.filter((d) => d.readingStatus === 'completed').length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`rm-btn rm-btn--sm ${statusFilter === key && !selectedCollectionId ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                style={{ justifyContent: 'flex-start' }}
                onClick={() => {
                  setStatusFilter(key);
                  setSelectedCollectionId(null);
                  setMobileRailOpen(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 6,
            }}
          >
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--rm-muted)' }}>
              COLLECTIONS
            </span>
            <button
              type="button"
              className="rm-btn rm-btn--icon rm-btn--ghost"
              onClick={() => setCreatingCollection((v) => !v)}
              title="New collection"
              aria-label="New collection"
            >
              <Plus size={13} />
            </button>
          </div>

          {creatingCollection && (
            <form onSubmit={handleCreateCollection} style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
              <input
                className="rm-input"
                style={{ flex: 1, minWidth: 0, padding: '4px 8px', fontSize: 12 }}
                placeholder="Collection name"
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                autoFocus
              />
              <button type="submit" className="rm-btn rm-btn--sm rm-btn--primary">
                Add
              </button>
            </form>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {collections.length === 0 ? (
              <span style={{ fontSize: 12, color: 'var(--rm-muted)' }}>No collections yet</span>
            ) : (
              collections.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  className={`rm-btn rm-btn--sm ${selectedCollectionId === col.id ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                  style={{ justifyContent: 'flex-start' }}
                  onClick={() => {
                    setSelectedCollectionId((prev) => (prev === col.id ? null : col.id));
                    setMobileRailOpen(false);
                  }}
                >
                  {col.name}
                </button>
              ))
            )}
          </div>
        </div>

        {mounts.length > 0 && (
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--rm-muted)', marginBottom: 6 }}>
              MOUNTED FOLDERS
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {mounts.map((m) => (
                <div
                  key={m.id}
                  style={{
                    padding: 8,
                    borderRadius: 6,
                    border: '1px solid var(--rm-border)',
                    background: 'var(--rm-bg)',
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{m.name}</div>
                  <div style={{ color: 'var(--rm-muted)', fontSize: 11 }}>
                    {m.documentCount} PDFs - {m.permissionState}
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                    {m.permissionState !== 'granted' ? (
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm rm-btn--primary"
                        onClick={() => void handleReconnectMount(m)}
                      >
                        Reconnect
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm"
                        onClick={() => void handleRescanMount(m)}
                      >
                        <RefreshCw size={11} />
                        <span>Rescan</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="rm-storage-box">
          <div className="rm-storage-row">
            <div className="rm-storage-row__label">
              <HardDrive size={13} />
              <span>
                {storageUsage
                  ? `${formatBytes(storageUsage.usageBytes)} / ${formatBytes(storageUsage.quotaBytes || 1)}`
                  : 'Local OPFS'}
              </span>
            </div>
            <button
              type="button"
              className="rm-btn rm-btn--icon rm-btn--ghost rm-storage-info-btn"
              onClick={() => setShowPersistInfo((prev) => !prev)}
              aria-label="What is persistent storage?"
              aria-expanded={showPersistInfo}
              title="What is persistent storage?"
            >
              <Info size={13} />
            </button>
          </div>
          {showPersistInfo && (
            <div
              className="rm-storage-info-card"
              role="region"
              aria-label="Persistent storage info"
            >
              <div className="rm-storage-info-card__title">About persistent storage</div>
              <p>
                Your PDFs, highlights, and notes are already saved locally in this browser across
                reloads.
              </p>
              <p>
                Persistent storage asks the browser to protect this data from automatic cleanup if
                your device runs very low on disk space.
              </p>
              <p>
                Chrome, Edge, and Brave grant it automatically after you bookmark this site or use
                it regularly. Firefox shows a permission prompt when you click the button.
              </p>
              <button
                type="button"
                className="rm-btn rm-btn--sm"
                style={{ width: '100%', marginTop: 4 }}
                onClick={() => setShowPersistInfo(false)}
              >
                Got it
              </button>
            </div>
          )}
          {storageUsage && !storageUsage.persisted && (
            <button
              type="button"
              className="rm-btn rm-btn--sm"
              style={{ marginTop: 6, width: '100%' }}
              onClick={() => void handleRequestPersist()}
            >
              Protect Local Storage
            </button>
          )}
          {storageUsage?.persisted && (
            <div className="rm-mono" style={{ fontSize: 10.5, color: 'var(--rm-success)', marginTop: 4 }}>
              Persistent storage active
            </div>
          )}
        </div>
      </aside>

      <div className="rm-library__main">
        {disconnectedMounts.length > 0 && (
          <div className="rm-banner" role="alert">
            <span>
              <FolderSync size={14} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              {disconnectedMounts.length} mounted folder(s) require read permission after browser restart.
            </span>
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--primary"
              onClick={() => void handleReconnectMount(disconnectedMounts[0]!)}
            >
              Reconnect Folder ({disconnectedMounts[0]!.name})
            </button>
          </div>
        )}

        <div className="rm-library__toolbar">
          <button
            type="button"
            className={`rm-btn rm-library__rail-toggle ${statusFilter !== 'all' || selectedCollectionId ? 'rm-btn--active' : ''}`}
            onClick={() => setMobileRailOpen((v) => !v)}
            aria-expanded={mobileRailOpen}
            aria-label="Toggle filters and collections"
          >
            <SlidersHorizontal size={14} />
            <span>Filters</span>
          </button>

          <div className="rm-library__search">
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--rm-muted)',
              }}
            />
            <input
              type="search"
              className="rm-input"
              style={{ width: '100%', paddingLeft: 32 }}
              placeholder={`Search ${docs.length} local PDFs by title, author, tag, or filename...`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <select
            className="rm-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as LibrarySort)}
            aria-label="Sort library"
          >
            <option value="recent">Sort: Recent</option>
            <option value="title">Sort: Title</option>
            <option value="pages">Sort: Page Count</option>
            <option value="size">Sort: File Size</option>
          </select>

          <div className="rm-seg" role="group" aria-label="Library layout">
            <button
              type="button"
              className={`rm-seg__btn ${layout === 'grid' ? 'is-active' : ''}`}
              onClick={() => setLayout('grid')}
              title="Grid view"
            >
              <Grid2x2 size={14} />
            </button>
            <button
              type="button"
              className={`rm-seg__btn ${layout === 'list' ? 'is-active' : ''}`}
              onClick={() => setLayout('list')}
              title="List view"
            >
              <List size={14} />
            </button>
            <button
              type="button"
              className={`rm-seg__btn ${layout === 'table' ? 'is-active' : ''}`}
              onClick={() => setLayout('table')}
              title="Compact table view"
            >
              <Table2 size={14} />
            </button>
          </div>

          <span className="rm-toolbar-sep" aria-hidden="true" />

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void handleIngest(e.target.files);
                e.target.value = '';
              }
            }}
          />

          <button
            type="button"
            className="rm-btn rm-btn--primary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} />
            <span>Add PDFs</span>
          </button>

          {supportsDirectoryPicker && (
            <button type="button" className="rm-btn" onClick={() => void handleMountFolder()}>
              <FolderOpen size={14} />
              <span>Mount Folder</span>
            </button>
          )}

          <div className="rm-collection-export" role="group" aria-label="Export pack">
            {(
              [
                ['markdown', 'MD'],
                ['bibtex', 'BibTeX'],
                ['json', 'JSON'],
              ] as Array<[CollectionExportFormat, string]>
            ).map(([fmt, label]) => (
              <button
                key={fmt}
                type="button"
                className="rm-btn rm-btn--sm"
                title={
                  selectedCollectionId
                    ? `Export selected collection as ${label}`
                    : `Export full library pack as ${label}`
                }
                onClick={() => {
                  const targetId = selectedCollectionId ?? 'all';
                  void downloadCollectionPack(targetId, fmt, {
                    includeNotes: settings.syncExport.exportIncludeNotes,
                    includeVocab: settings.syncExport.exportIncludeVocab,
                  })
                    .then((res) =>
                      pushToast(`Exported ${res.documentCount} documents (${res.filename})`),
                    )
                    .catch((err) =>
                      pushToast(err instanceof Error ? err.message : 'Export failed'),
                    );
                }}
              >
                <Download size={12} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div ref={scrollRef} className="rm-library__scroll">
          {filteredDocs.length === 0 ? (
            <div
              style={{
                border: '1px dashed var(--rm-border-strong)',
                borderRadius: 10,
                padding: 40,
                textAlign: 'center',
                color: 'var(--rm-muted)',
              }}
            >
              <p style={{ margin: '0 0 10px', fontSize: 15, color: 'var(--rm-ink)', fontWeight: 500 }}>
                {docs.length === 0
                  ? 'Drop PDF files anywhere here to begin'
                  : 'No PDFs match your current filter'}
              </p>
              <p style={{ margin: 0, fontSize: 12.5 }}>
                All PDFs remain strictly local in your browser OPFS or mounted folders.
              </p>
            </div>
          ) : (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                if (layout === 'grid') {
                  const startIdx = virtualRow.index * columns;
                  const rowItems = filteredDocs.slice(startIdx, startIdx + columns);
                  return (
                    <div
                      key={virtualRow.key}
                      className="rm-doc-grid-row"
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${virtualRow.start}px)`,
                        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                      }}
                    >
                      {rowItems.map((doc) => (
                        <article
                          key={doc.id}
                          className="rm-doc-card"
                          onClick={() => void openDocument(doc.id)}
                        >
                          <div className="rm-doc-card__thumb">
                            <DocThumbnail docId={doc.id} title={doc.title} />
                            {doc.isPinned && (
                              <span
                                className="rm-badge"
                                style={{ position: 'absolute', top: 6, right: 6 }}
                              >
                                <Pin size={10} />
                              </span>
                            )}
                          </div>
                          <div className="rm-doc-card__title" title={doc.title}>
                            {doc.title}
                          </div>
                          <div className="rm-doc-card__meta">
                            <span className="rm-mono">
                              {doc.pageCount}p
                              {settings.libraryPerformance.showFileSizeInLibrary
                                ? ` · ${formatBytes(doc.fileSizeBytes)}`
                                : ''}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <button
                                type="button"
                                className="rm-chip"
                                onClick={(e) => void handleCycleStatus(e, doc)}
                                title="Cycle reading status"
                              >
                                {doc.readingStatus}
                              </button>
                              <button
                                type="button"
                                className="rm-tab__action"
                                onClick={(e) => void handleDeleteDoc(e, doc)}
                                title="Remove PDF"
                                aria-label={`Remove ${doc.title}`}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  );
                }

                const doc = filteredDocs[virtualRow.index];
                if (!doc) return null;
                return (
                  <div
                    key={virtualRow.key}
                    className="rm-doc-list-row"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    onClick={() => void openDocument(doc.id)}
                  >
                    <FileText size={15} style={{ flexShrink: 0, color: 'var(--rm-muted)' }} />
                    <span
                      style={{
                        flex: 1,
                        fontWeight: 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {doc.title}
                    </span>
                    <span
                      className="rm-muted rm-doc-list-row__author"
                      style={{ fontSize: 12, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {doc.author ?? doc.originalFilename}
                    </span>
                    <span className="rm-mono" style={{ fontSize: 11.5, color: 'var(--rm-muted)' }}>
                      p.{doc.lastPage}/{doc.pageCount}
                    </span>
                    {settings.libraryPerformance.showFileSizeInLibrary && (
                      <span
                        className="rm-mono rm-doc-list-row__size"
                        style={{ fontSize: 11.5, color: 'var(--rm-muted)', width: 68, textAlign: 'right' }}
                      >
                        {formatBytes(doc.fileSizeBytes)}
                      </span>
                    )}
                    <button
                      type="button"
                      className="rm-chip"
                      onClick={(e) => void handleCycleStatus(e, doc)}
                    >
                      {doc.readingStatus}
                    </button>
                    <button
                      type="button"
                      className="rm-tab__action"
                      onClick={(e) => void handleDeleteDoc(e, doc)}
                      aria-label={`Remove ${doc.title}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {isDraggingOver && (
        <div className="rm-drop-overlay">Drop PDFs to add them locally to Rulmark</div>
      )}
    </section>
  );
};
