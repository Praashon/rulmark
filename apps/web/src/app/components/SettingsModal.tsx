import React, { useEffect, useRef, useState } from 'react';
import { Cloud, Download, Lock, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import {
  DEFAULT_USER_SETTINGS,
  EDITORIAL_SWATCHES,
  type DefineDepth,
  type EraseGesture,
  type ErasePrecision,
  type ExportFormat,
  type HighlightBlendMode,
  type Keybindings,
  type ScrollMode,
  type SwatchId,
  type UserSettings,
  type ZKeyMode,
  type ZoomMode,
} from '@rulmark/shared';
import { formatKeybindingLabel } from '../board/boardUtils.js';
import { pdfEngine } from '../engine/pdfEngine.js';
import {
  db,
  exportFullLibraryBackup,
  importLibraryBackup,
} from '../storage/db.js';
import { clearRenderAndThumbnailCache } from '../storage/opfs.js';
import {
  downloadAndDecryptDocumentBlob,
  getSessionBlobPassphrase,
  setSessionBlobPassphrase,
  uploadEncryptedDocumentBlob,
} from '../study/blobSync.js';
import { syncClient } from '../study/syncClient.js';
import {
  useSettingsStore,
  type SelectableTheme,
} from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

type SettingsTab =
  | 'reading'
  | 'highlighting'
  | 'shortcuts'
  | 'libraryPerformance'
  | 'appearance'
  | 'syncExport';

const TAB_LABELS: Array<[SettingsTab, string]> = [
  ['reading', 'Reading'],
  ['highlighting', 'Highlighting & Define'],
  ['shortcuts', 'Shortcuts'],
  ['libraryPerformance', 'Library & Performance'],
  ['appearance', 'Appearance'],
  ['syncExport', 'Sync & Export'],
];

type ShortcutScope = 'global' | 'reader' | 'ink' | 'board';

const KEYBINDING_GROUPS: Array<{
  scope: ShortcutScope;
  title: string;
  items: Array<[keyof Keybindings, string]>;
}> = [
  {
    scope: 'global',
    title: 'Workspace & Navigation',
    items: [
      ['commandPalette', 'Command Palette'],
      ['search', 'Search in Document'],
      ['openBoard', 'Toggle Study Board'],
      ['toc', 'Toggle Outline Sidebar'],
      ['zenMode', 'Toggle Zen Mode'],
      ['nextPage', 'Next Page'],
      ['prevPage', 'Previous Page'],
      ['zoomIn', 'Zoom In'],
      ['zoomOut', 'Zoom Out'],
      ['fitWidth', 'Fit Width / Reset Zoom'],
    ],
  },
  {
    scope: 'reader',
    title: 'Highlighting & Reading',
    items: [
      ['highlight', 'Hold / Toggle Highlight'],
      ['erase', 'Erase / Peel Brush'],
      ['areaSelect', 'Area Highlight Box'],
      ['define', 'Instant Define'],
      ['note', 'Quick Note'],
      ['peekColors', 'Peek Original Colors'],
      ['toggleInk', 'Toggle Page Ink Mode'],
    ],
  },
  {
    scope: 'ink',
    title: 'Page Ink Tools (active in Ink mode)',
    items: [
      ['drawFreehand', 'Ink: Pen'],
      ['drawArrow', 'Ink: Arrow'],
      ['drawLine', 'Ink: Line'],
      ['drawRect', 'Ink: Rectangle'],
      ['drawEllipse', 'Ink: Ellipse'],
      ['drawText', 'Ink: Text'],
      ['drawEraser', 'Ink: Eraser'],
    ],
  },
  {
    scope: 'board',
    title: 'Study Board Tools (active on Board)',
    items: [
      ['boardSelect', 'Board: Select'],
      ['boardPan', 'Board: Hand / Pan'],
      ['boardPen', 'Board: Pen'],
      ['boardRect', 'Board: Rectangle'],
      ['boardEllipse', 'Board: Ellipse'],
      ['boardArrow', 'Board: Arrow'],
      ['boardLine', 'Board: Line'],
      ['boardText', 'Board: Text'],
      ['boardSticky', 'Board: Sticky Note'],
      ['boardEraser', 'Board: Eraser'],
    ],
  },
];

function SettingRow({
  label,
  hint,
  control,
  searchTerm,
}: {
  label: string;
  hint?: string;
  control: React.ReactNode;
  searchTerm: string;
}) {
  if (
    searchTerm.trim() &&
    !label.toLowerCase().includes(searchTerm.toLowerCase()) &&
    !(hint ?? '').toLowerCase().includes(searchTerm.toLowerCase())
  ) {
    return null;
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
        padding: '10px 0',
        borderBottom: '1px solid var(--rm-border)',
      }}
    >
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{label}</div>
        {hint && <div style={{ fontSize: 11.5, color: 'var(--rm-muted)' }}>{hint}</div>}
      </div>
      <div>{control}</div>
    </div>
  );
}

export const SettingsModal: React.FC = () => {
  const open = useWorkspaceStore((s) => s.settingsOpen);
  const setOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const pushToast = useWorkspaceStore((s) => s.pushToast);
  const bumpLibraryRevision = useWorkspaceStore((s) => s.bumpLibraryRevision);

  const settings = useSettingsStore((s) => s.settings);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const surfaceOverride = useSettingsStore((s) => s.surfaceOverride);
  const syncServerUrl = useSettingsStore((s) => s.syncServerUrl);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const setSelectableTheme = useSettingsStore((s) => s.setSelectableTheme);
  const setSyncServerUrl = useSettingsStore((s) => s.setSyncServerUrl);
  const resetSection = useSettingsStore((s) => s.resetSection);

  const [activeTab, setActiveTab] = useState<SettingsTab>('reading');
  const [searchTerm, setSearchTerm] = useState('');
  const [recordingKey, setRecordingKey] = useState<keyof Keybindings | null>(null);
  const [newSwatchName, setNewSwatchName] = useState('');
  const [newSwatchHex, setNewSwatchHex] = useState('#2456d6');

  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [sessionUser, setSessionUser] = useState<{ email: string; name: string } | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [blobPassphrase, setBlobPassphrase] = useState(() => getSessionBlobPassphrase());
  const [blobBusy, setBlobBusy] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const baseUrl = syncServerUrl.replace(/\/+$/, '');
    if (!baseUrl || settings.syncExport.offlineModeOnly) return;
    fetch(`${baseUrl}/api/auth/get-session`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: { email?: string; name?: string } } | null) => {
        if (data?.user?.email) {
          setSessionUser({ email: data.user.email, name: data.user.name ?? data.user.email });
        } else {
          setSessionUser(null);
        }
      })
      .catch(() => {
      });
  }, [open, syncServerUrl, settings.syncExport.offlineModeOnly]);

  useEffect(() => {
    if (!recordingKey) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingKey(null);
        return;
      }
      if (['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) {
        return;
      }
      const parts: string[] = [];
      if (e.ctrlKey || e.metaKey) parts.push('Mod');
      if (e.shiftKey) parts.push('Shift');
      if (e.altKey) parts.push('Alt');
      parts.push(e.code);
      const combo = parts.join('+');

      void updateSettings((prev) => ({
        ...prev,
        shortcuts: {
          ...prev.shortcuts,
          keybindings: {
            ...prev.shortcuts.keybindings,
            [recordingKey]: combo,
          },
        },
      }));
      setRecordingKey(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recordingKey, updateSettings]);

  if (!open) return null;

  const patch = (updater: (prev: UserSettings) => UserSettings) => {
    void updateSettings(updater);
  };

  const currentSelectableTheme: SelectableTheme =
    settings.appearance.theme === 'system'
      ? 'system'
      : surfaceOverride ?? resolvedTheme;

  const handleExportBackup = async () => {
    const json = await exportFullLibraryBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rulmark-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    pushToast('Exported full JSON library backup');
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const res = await importLibraryBackup(text);
      bumpLibraryRevision();
      pushToast(
        `Imported ${res.importedCounts.documents ?? 0} docs and ${res.importedCounts.highlights ?? 0} highlights`,
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Invalid backup file');
    }
  };

  const handleAuthAction = async (mode: 'signin' | 'signup') => {
    const baseUrl = syncServerUrl.replace(/\/+$/, '');
    if (!baseUrl) return;
    setSyncBusy(true);
    try {
      const endpoint =
        mode === 'signin' ? '/api/auth/sign-in/email' : '/api/auth/sign-up/email';
      const body =
        mode === 'signin'
          ? { email: authEmail, password: authPassword }
          : { email: authEmail, password: authPassword, name: authName || authEmail };
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const msg = await res.text();
        throw new Error(msg || `Auth failed (${res.status})`);
      }
      const data = (await res.json()) as { user?: { email?: string; name?: string } };
      setSessionUser({
        email: data.user?.email ?? authEmail,
        name: data.user?.name ?? authEmail,
      });
      pushToast('Signed in to Rulmark Sync');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (settings.syncExport.offlineModeOnly) {
      pushToast('Disable Offline Mode Only to sync with server');
      return;
    }
    setSyncBusy(true);
    try {
      const summary = await syncClient.pushAndPull(syncServerUrl);
      bumpLibraryRevision();
      pushToast(
        `Synced: pushed ${summary.acceptedCount}, pulled ${summary.pulledCount}`,
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSignOut = async () => {
    const baseUrl = syncServerUrl.replace(/\/+$/, '');
    await fetch(`${baseUrl}/api/auth/sign-out`, {
      method: 'POST',
      credentials: 'include',
    }).catch(() => undefined);
    setSessionUser(null);
    pushToast('Signed out');
  };

  const handleUploadEncryptedBlobs = async () => {
    if (!syncServerUrl.trim()) {
      pushToast('Enter a sync server URL first');
      return;
    }
    if (!blobPassphrase.trim()) {
      pushToast('Enter an encryption passphrase first');
      return;
    }
    setSessionBlobPassphrase(blobPassphrase);
    setBlobBusy(true);
    try {
      const docs = await db.documents
        .filter((d) => d.deletedAt === null && d.storageMode !== 'remote_ref')
        .toArray();
      let uploaded = 0;
      for (const doc of docs) {
        if (doc.storageMode === 'opfs' || doc.storageMode === 'idb_blob' || doc.storageMode === 'sample') {
          await uploadEncryptedDocumentBlob(doc, syncServerUrl, blobPassphrase);
          uploaded += 1;
        }
      }
      pushToast(`Encrypted and uploaded ${uploaded} PDF blob${uploaded === 1 ? '' : 's'}`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Encrypted upload failed');
    } finally {
      setBlobBusy(false);
    }
  };

  const handleDownloadRemoteBlobs = async () => {
    if (!syncServerUrl.trim()) {
      pushToast('Enter a sync server URL first');
      return;
    }
    if (!blobPassphrase.trim()) {
      pushToast('Enter an encryption passphrase first');
      return;
    }
    setSessionBlobPassphrase(blobPassphrase);
    setBlobBusy(true);
    try {
      const docs = await db.documents
        .filter((d) => d.deletedAt === null && d.storageMode === 'remote_ref')
        .toArray();
      let downloaded = 0;
      for (const doc of docs) {
        await downloadAndDecryptDocumentBlob(doc.id, syncServerUrl, blobPassphrase);
        await db.documents.update(doc.id, {
          storageMode: 'opfs',
          localPathOrKey: `/pdfs/${doc.id}.pdf`,
          updatedAt: new Date().toISOString(),
        });
        downloaded += 1;
      }
      bumpLibraryRevision();
      pushToast(`Downloaded and decrypted ${downloaded} remote PDF${downloaded === 1 ? '' : 's'}`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Remote PDF decryption failed');
    } finally {
      setBlobBusy(false);
    }
  };

  const showSection = (tab: SettingsTab) => searchTerm.trim().length > 0 || activeTab === tab;

  return (
    <div className="rm-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="rm-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Rulmark Settings"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            borderBottom: '1px solid var(--rm-border)',
          }}
        >
          <strong style={{ fontSize: 15, fontFamily: 'var(--rm-font-display)' }}>Settings</strong>
          <input
            type="search"
            className="rm-input"
            style={{ marginLeft: 12, width: 240, padding: '4px 9px', fontSize: 12.5 }}
            placeholder="Search settings..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          <button
            type="button"
            className="rm-btn rm-btn--sm"
            style={{ marginLeft: 'auto' }}
            onClick={() => void resetSection(activeTab)}
            title="Reset current section to defaults"
          >
            <RotateCcw size={12} />
            <span>Reset Section</span>
          </button>
          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            onClick={() => setOpen(false)}
            aria-label="Close settings"
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <nav
            aria-label="Settings categories"
            style={{
              width: 210,
              borderRight: '1px solid var(--rm-border)',
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              background: 'var(--rm-bg)',
            }}
          >
            {TAB_LABELS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`rm-btn rm-btn--sm ${activeTab === key ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                style={{ justifyContent: 'flex-start' }}
                onClick={() => {
                  setActiveTab(key);
                  setSearchTerm('');
                }}
              >
                {label}
              </button>
            ))}
          </nav>

          <div style={{ flex: 1, padding: '14px 20px', overflowY: 'auto' }}>
            {showSection('reading') && (
              <section style={{ marginBottom: 22 }}>
                <h3 style={{ margin: '0 0 6px', fontSize: 13.5 }}>Reading</h3>
                <SettingRow
                  searchTerm={searchTerm}
                  label="Default zoom mode"
                  control={
                    <select
                      className="rm-select"
                      value={settings.reading.defaultZoomMode}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          reading: { ...p.reading, defaultZoomMode: e.target.value as ZoomMode },
                        }))
                      }
                    >
                      <option value="fit-width">Fit Width</option>
                      <option value="fit-page">Fit Page</option>
                      <option value="custom">Custom Scale</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Default zoom scale"
                  hint="Applied when zoom mode is set to custom"
                  control={
                    <input
                      type="number"
                      className="rm-input rm-mono"
                      style={{ width: 80 }}
                      min={0.25}
                      max={4}
                      step={0.1}
                      value={settings.reading.defaultZoomScale}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          reading: {
                            ...p.reading,
                            defaultZoomScale: Number(e.target.value) || 1,
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Page gap (px)"
                  control={
                    <input
                      type="number"
                      className="rm-input rm-mono"
                      style={{ width: 80 }}
                      min={4}
                      max={64}
                      value={settings.reading.pageGapPx}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          reading: {
                            ...p.reading,
                            pageGapPx: Math.max(4, Math.min(64, Number(e.target.value) || 20)),
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Default scroll mode"
                  control={
                    <select
                      className="rm-select"
                      value={settings.reading.scrollMode}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          reading: { ...p.reading, scrollMode: e.target.value as ScrollMode },
                        }))
                      }
                    >
                      <option value="continuous">Continuous</option>
                      <option value="single">Single Page</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Show page number badges"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.reading.showPageNumbers}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          reading: { ...p.reading, showPageNumbers: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Restore last visited page"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.reading.restoreLastPage}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          reading: { ...p.reading, restoreLastPage: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Smooth scrolling"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.reading.smoothScroll}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          reading: { ...p.reading, smoothScroll: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Keep screen awake while reading"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.reading.keepAwake}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          reading: { ...p.reading, keepAwake: e.target.checked },
                        }))
                      }
                    />
                  }
                />
              </section>
            )}

            {showSection('highlighting') && (
              <section style={{ marginBottom: 22 }}>
                <h3 style={{ margin: '0 0 6px', fontSize: 13.5 }}>Highlighting & Instant Define</h3>
                <SettingRow
                  searchTerm={searchTerm}
                  label="Default highlight swatch"
                  control={
                    <select
                      className="rm-select"
                      value={settings.highlighting.defaultColorPresetId}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            defaultColorPresetId: e.target.value as SwatchId,
                          },
                        }))
                      }
                    >
                      {EDITORIAL_SWATCHES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.defaultLabel})
                        </option>
                      ))}
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Z-key mode"
                  hint="Toggle keeps Z mode active until tapped again; Highlight/Erase require holding Z"
                  control={
                    <select
                      className="rm-select"
                      value={settings.highlighting.zKeyMode}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: { ...p.highlighting, zKeyMode: e.target.value as ZKeyMode },
                        }))
                      }
                    >
                      <option value="toggle">Toggle (Tap Z)</option>
                      <option value="highlight">Hold Z to Highlight</option>
                      <option value="erase">Hold Z to Erase</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Tap Z on existing selection"
                  hint="Convert selected text immediately into a highlight"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.highlighting.tapZOnSelection}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: { ...p.highlighting, tapZOnSelection: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Erase gesture"
                  control={
                    <select
                      className="rm-select"
                      value={settings.highlighting.eraseGesture}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            eraseGesture: e.target.value as EraseGesture,
                          },
                        }))
                      }
                    >
                      <option value="both">Click or Drag-Peel</option>
                      <option value="drag_strike">Drag-Peel Only</option>
                      <option value="click">Click Only</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Erase precision"
                  control={
                    <select
                      className="rm-select"
                      value={settings.highlighting.erasePrecision}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            erasePrecision: e.target.value as ErasePrecision,
                          },
                        }))
                      }
                    >
                      <option value="segment">Partial Segment Trim/Split</option>
                      <option value="whole">Whole Highlight</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Highlight opacity"
                  control={
                    <input
                      type="range"
                      min={0.15}
                      max={0.85}
                      step={0.05}
                      value={settings.highlighting.defaultOpacity}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            defaultOpacity: Number(e.target.value),
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Blend mode"
                  control={
                    <select
                      className="rm-select"
                      value={settings.highlighting.blendMode}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            blendMode: e.target.value as HighlightBlendMode,
                          },
                        }))
                      }
                    >
                      <option value="auto">Auto (Theme-aware)</option>
                      <option value="multiply">Multiply</option>
                      <option value="screen">Screen</option>
                      <option value="normal">Normal</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Auto-open note on new highlight"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.highlighting.autoCreateHighlightNote}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            autoCreateHighlightNote: e.target.checked,
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Instant Define enabled"
                  hint="Show definitions when selecting words or pressing D"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.highlighting.instantDefineEnabled}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            instantDefineEnabled: e.target.checked,
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Default definition depth"
                  control={
                    <select
                      className="rm-select"
                      value={settings.highlighting.defineDepth}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            defineDepth: e.target.value as DefineDepth,
                          },
                        }))
                      }
                    >
                      <option value="one_word">One-Word</option>
                      <option value="concise">Concise</option>
                      <option value="comprehensive">Comprehensive</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Auto-define short Z-highlights"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.highlighting.defineAutoTriggerOnHighlight}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            defineAutoTriggerOnHighlight: e.target.checked,
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Online dictionary fallback"
                  hint="Fetch Free Dictionary / Wikipedia when absent from offline core lexicon"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.highlighting.defineOnlineFallback}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            defineOnlineFallback: e.target.checked,
                          },
                        }))
                      }
                    />
                  }
                />

                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                    Custom Swatches
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                    <input
                      className="rm-input"
                      placeholder="Label (e.g. Exam)"
                      value={newSwatchName}
                      onChange={(e) => setNewSwatchName(e.target.value)}
                    />
                    <input
                      type="color"
                      value={newSwatchHex}
                      onChange={(e) => setNewSwatchHex(e.target.value)}
                      aria-label="Pick custom swatch color"
                    />
                    <button
                      type="button"
                      className="rm-btn rm-btn--sm rm-btn--primary"
                      onClick={() => {
                        if (!newSwatchName.trim()) return;
                        const id = `custom_${Date.now().toString(36)}`;
                        patch((p) => ({
                          ...p,
                          highlighting: {
                            ...p.highlighting,
                            customSwatches: [
                              ...p.highlighting.customSwatches,
                              { id, name: newSwatchName.trim(), hex: newSwatchHex },
                            ],
                          },
                        }));
                        setNewSwatchName('');
                      }}
                    >
                      <Plus size={12} />
                      <span>Add</span>
                    </button>
                  </div>
                  {settings.highlighting.customSwatches.map((sw) => (
                    <div
                      key={sw.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '4px 0',
                      }}
                    >
                      <span
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: '50%',
                          background: sw.hex,
                        }}
                      />
                      <span style={{ fontSize: 12.5 }}>{sw.name}</span>
                      <span className="rm-mono" style={{ fontSize: 11, color: 'var(--rm-muted)' }}>
                        {sw.hex}
                      </span>
                      <button
                        type="button"
                        className="rm-tab__action"
                        style={{ marginLeft: 'auto' }}
                        onClick={() =>
                          patch((p) => ({
                            ...p,
                            highlighting: {
                              ...p.highlighting,
                              customSwatches: p.highlighting.customSwatches.filter(
                                (c) => c.id !== sw.id,
                              ),
                            },
                          }))
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {showSection('shortcuts') && (
              <section style={{ marginBottom: 22 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    marginBottom: 6,
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 13.5 }}>Keyboard Shortcuts</h3>
                  <button
                    type="button"
                    className="rm-btn rm-btn--sm"
                    onClick={() =>
                      patch((p) => ({
                        ...p,
                        shortcuts: {
                          ...p.shortcuts,
                          keybindings: { ...DEFAULT_USER_SETTINGS.shortcuts.keybindings },
                        },
                      }))
                    }
                  >
                    <RotateCcw size={12} />
                    <span>Reset all shortcuts</span>
                  </button>
                </div>
                <SettingRow
                  searchTerm={searchTerm}
                  label="Enable reader and board shortcuts"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.shortcuts.enabled}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          shortcuts: { ...p.shortcuts, enabled: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                {KEYBINDING_GROUPS.map((group) => {
                  const counts = new Map<string, number>();
                  for (const [k] of group.items) {
                    const val = settings.shortcuts.keybindings[k];
                    counts.set(val, (counts.get(val) ?? 0) + 1);
                  }
                  const hasVisible = group.items.some(
                    ([, lbl]) =>
                      !searchTerm.trim() ||
                      lbl.toLowerCase().includes(searchTerm.toLowerCase()),
                  );
                  if (!hasVisible) return null;
                  return (
                    <div key={group.scope} style={{ marginTop: 14 }}>
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: 'var(--rm-muted)',
                          marginBottom: 4,
                        }}
                      >
                        {group.title}
                      </div>
                      {group.items.map(([keyName, label]) => {
                        const combo = settings.shortcuts.keybindings[keyName];
                        const isDup = (counts.get(combo) ?? 0) > 1;
                        return (
                          <SettingRow
                            key={keyName}
                            searchTerm={searchTerm}
                            label={label}
                            hint={isDup ? 'Conflicts with another shortcut in this group' : undefined}
                            control={
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                {isDup && (
                                  <span className="rm-badge" style={{ color: '#b83d35' }}>
                                    Conflict
                                  </span>
                                )}
                                <button
                                  type="button"
                                  className={`rm-btn rm-btn--sm ${recordingKey === keyName ? 'rm-btn--primary' : ''}`}
                                  onClick={() => setRecordingKey(keyName)}
                                >
                                  <span className="rm-mono">
                                    {recordingKey === keyName
                                      ? 'Press new key...'
                                      : formatKeybindingLabel(combo)}
                                  </span>
                                </button>
                              </div>
                            }
                          />
                        );
                      })}
                    </div>
                  );
                })}
              </section>
            )}

            {showSection('libraryPerformance') && (
              <section style={{ marginBottom: 22 }}>
                <h3 style={{ margin: '0 0 6px', fontSize: 13.5 }}>Library & Performance</h3>
                <SettingRow
                  searchTerm={searchTerm}
                  label="Max cached page bitmaps"
                  control={
                    <input
                      type="number"
                      className="rm-input rm-mono"
                      style={{ width: 80 }}
                      min={2}
                      max={32}
                      value={settings.libraryPerformance.maxCachedPages}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          libraryPerformance: {
                            ...p.libraryPerformance,
                            maxCachedPages: Math.max(2, Math.min(32, Number(e.target.value) || 8)),
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Prefetch adjacent pages"
                  control={
                    <input
                      type="number"
                      className="rm-input rm-mono"
                      style={{ width: 80 }}
                      min={0}
                      max={6}
                      value={settings.libraryPerformance.prefetchAdjacentPages}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          libraryPerformance: {
                            ...p.libraryPerformance,
                            prefetchAdjacentPages: Math.max(0, Math.min(6, Number(e.target.value) || 2)),
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Max HiDPI render scale"
                  control={
                    <input
                      type="number"
                      className="rm-input rm-mono"
                      style={{ width: 80 }}
                      min={1}
                      max={4}
                      step={0.5}
                      value={settings.libraryPerformance.textLayerMaxScale}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          libraryPerformance: {
                            ...p.libraryPerformance,
                            textLayerMaxScale: Math.max(1, Math.min(4, Number(e.target.value) || 2.5)),
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Show file sizes in library"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.libraryPerformance.showFileSizeInLibrary}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          libraryPerformance: {
                            ...p.libraryPerformance,
                            showFileSizeInLibrary: e.target.checked,
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Confirm before deleting PDFs"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.libraryPerformance.confirmBeforeDelete}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          libraryPerformance: {
                            ...p.libraryPerformance,
                            confirmBeforeDelete: e.target.checked,
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Clear cached page snapshots & thumbnails"
                  hint="Frees OPFS render cache without deleting PDFs or annotations"
                  control={
                    <button
                      type="button"
                      className="rm-btn rm-btn--sm"
                      onClick={() => {
                        pdfEngine.clearCaches();
                        void clearRenderAndThumbnailCache().then(() =>
                          pushToast('Cleared render and thumbnail cache'),
                        );
                      }}
                    >
                      Clear Cache
                    </button>
                  }
                />
              </section>
            )}

            {showSection('appearance') && (
              <section style={{ marginBottom: 22 }}>
                <h3 style={{ margin: '0 0 6px', fontSize: 13.5 }}>Appearance</h3>
                <SettingRow
                  searchTerm={searchTerm}
                  label="Reader surface theme"
                  control={
                    <select
                      className="rm-select"
                      value={currentSelectableTheme}
                      onChange={(e) => void setSelectableTheme(e.target.value as SelectableTheme)}
                    >
                      <option value="paper">Paper (Light Editorial)</option>
                      <option value="sepia">Sepia Study</option>
                      <option value="ink">Smart Dark (Ink)</option>
                      <option value="high_contrast">High Contrast</option>
                      <option value="system">Match System</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="UI font scale"
                  control={
                    <input
                      type="range"
                      min={0.8}
                      max={1.4}
                      step={0.05}
                      value={settings.appearance.readerFontScale}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          appearance: {
                            ...p.appearance,
                            readerFontScale: Number(e.target.value),
                          },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Compact control density"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.appearance.compactDensity}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          appearance: { ...p.appearance, compactDensity: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Sketchy Rough.js style on Study Board"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.appearance.boardSketchyStyle}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          appearance: { ...p.appearance, boardSketchyStyle: e.target.checked },
                        }))
                      }
                    />
                  }
                />
              </section>
            )}

            {showSection('syncExport') && (
              <section>
                <h3 style={{ margin: '0 0 6px', fontSize: 13.5 }}>Sync & Export</h3>
                <SettingRow
                  searchTerm={searchTerm}
                  label="Default annotation export format"
                  control={
                    <select
                      className="rm-select"
                      value={settings.syncExport.exportDefaultFormat}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          syncExport: {
                            ...p.syncExport,
                            exportDefaultFormat: e.target.value as ExportFormat,
                          },
                        }))
                      }
                    >
                      <option value="markdown">Markdown</option>
                      <option value="json">JSON</option>
                      <option value="bibtex">BibTeX</option>
                    </select>
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Include notes in export"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.syncExport.exportIncludeNotes}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          syncExport: { ...p.syncExport, exportIncludeNotes: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Include vocabulary deck in export"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.syncExport.exportIncludeVocab}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          syncExport: { ...p.syncExport, exportIncludeVocab: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Offline mode only (disable network sync)"
                  control={
                    <input
                      type="checkbox"
                      checked={settings.syncExport.offlineModeOnly}
                      onChange={(e) =>
                        patch((p) => ({
                          ...p,
                          syncExport: { ...p.syncExport, offlineModeOnly: e.target.checked },
                        }))
                      }
                    />
                  }
                />
                <SettingRow
                  searchTerm={searchTerm}
                  label="Full Library Backup (JSON)"
                  hint="Export or restore all metadata, highlights, notes, vocab, and study boards"
                  control={
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm"
                        onClick={() => void handleExportBackup()}
                      >
                        <Download size={12} />
                        <span>Export</span>
                      </button>
                      <input
                        ref={importInputRef}
                        type="file"
                        accept=".json,application/json"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            void handleImportBackup(f);
                            e.target.value = '';
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm"
                        onClick={() => importInputRef.current?.click()}
                      >
                        <Upload size={12} />
                        <span>Restore</span>
                      </button>
                    </div>
                  }
                />

                <div
                  style={{
                    marginTop: 14,
                    padding: 12,
                    borderRadius: 8,
                    border: '1px solid var(--rm-border)',
                    background: 'var(--rm-paper)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                    <Cloud size={14} />
                    <span>Optional Self-Hosted Sync Server</span>
                  </div>
                  <input
                    className="rm-input rm-mono"
                    style={{ fontSize: 12 }}
                    placeholder="http://localhost:8787"
                    value={syncServerUrl}
                    onChange={(e) => setSyncServerUrl(e.target.value)}
                  />
                  {sessionUser ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12.5 }}>Signed in as {sessionUser.email}</span>
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm rm-btn--primary"
                        disabled={syncBusy}
                        onClick={() => void handleSyncNow()}
                      >
                        {syncBusy ? 'Syncing...' : 'Sync Now'}
                      </button>
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm"
                        onClick={() => void handleSignOut()}
                      >
                        Sign Out
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <input
                        className="rm-input"
                        style={{ flex: 1, minWidth: 140, fontSize: 12 }}
                        placeholder="Email"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                      />
                      <input
                        type="password"
                        className="rm-input"
                        style={{ flex: 1, minWidth: 120, fontSize: 12 }}
                        placeholder="Password"
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                      />
                      <input
                        className="rm-input"
                        style={{ width: 120, fontSize: 12 }}
                        placeholder="Name (sign up)"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                      />
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm rm-btn--primary"
                        disabled={syncBusy || !authEmail || !authPassword}
                        onClick={() => void handleAuthAction('signin')}
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm"
                        disabled={syncBusy || !authEmail || !authPassword}
                        onClick={() => void handleAuthAction('signup')}
                      >
                        Register
                      </button>
                    </div>
                  )}

                  <div
                    style={{
                      marginTop: 6,
                      paddingTop: 10,
                      borderTop: '1px solid var(--rm-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 }}>
                      <Lock size={13} />
                      <span>Encrypted Remote PDF Blob Sync (AES-256-GCM)</span>
                    </div>
                    <input
                      type="password"
                      className="rm-input"
                      style={{ fontSize: 12 }}
                      placeholder="Client-side encryption passphrase (session only)"
                      value={blobPassphrase}
                      onChange={(e) => {
                        setBlobPassphrase(e.target.value);
                        setSessionBlobPassphrase(e.target.value);
                      }}
                    />
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm"
                        disabled={blobBusy || !sessionUser || !blobPassphrase.trim()}
                        onClick={() => void handleUploadEncryptedBlobs()}
                      >
                        <Upload size={12} />
                        <span>{blobBusy ? 'Working...' : 'Upload Local PDFs'}</span>
                      </button>
                      <button
                        type="button"
                        className="rm-btn rm-btn--sm"
                        disabled={blobBusy || !sessionUser || !blobPassphrase.trim()}
                        onClick={() => void handleDownloadRemoteBlobs()}
                      >
                        <Download size={12} />
                        <span>Download Remote PDFs</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
