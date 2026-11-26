import React from 'react';
import { X } from 'lucide-react';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

function formatBinding(raw: string): string {
  return raw
    .replace(/^Mod\+/, 'Ctrl/Cmd+')
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace('Equal', '+')
    .replace('Minus', '-');
}

export const ShortcutSheet: React.FC = () => {
  const shortcutsOpen = useWorkspaceStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useWorkspaceStore((s) => s.setShortcutsOpen);
  const kb = useSettingsStore((s) => s.settings.shortcuts.keybindings);

  if (!shortcutsOpen) return null;

  const groups: Array<{ title: string; items: Array<[string, string]> }> = [
    {
      title: 'Highlighting & Peel',
      items: [
        [formatBinding(kb.highlight), 'Hold or toggle highlight mode (tap on selection to mark)'],
        [`Shift + ${formatBinding(kb.highlight)} or ${formatBinding(kb.erase)}`, 'Erase / peel brush over existing highlights'],
        [`${formatBinding(kb.highlight)} + Alt or ${formatBinding(kb.areaSelect)}`, 'Area box highlight & crop capture'],
        ['1 - 6', 'Switch editorial highlight swatch (Amber, Sage, Rose, Slate, Sand, Mint)'],
        [`${formatBinding(kb.highlight)} + Wheel`, 'Cycle highlight swatch while holding highlight key'],
        [formatBinding(kb.note), 'Quick-focus note on newly created or selected highlight (3s window)'],
        ['Backspace / Delete', 'Delete focused highlight'],
        ['Ctrl/Cmd + Z / Shift+Z', '100-step atomic Undo / Redo'],
      ],
    },
    {
      title: 'Reading & Navigation',
      items: [
        [formatBinding(kb.commandPalette), 'Open instant Command Palette (1,000+ PDFs)'],
        ['Ctrl/Cmd + Tab', 'Cycle recently used PDF tabs'],
        ['Ctrl/Cmd + 1..9', 'Jump directly to open tab 1..9'],
        [formatBinding(kb.search), 'Search inside active PDF'],
        [formatBinding(kb.toc), 'Toggle Table of Contents sidebar'],
        [formatBinding(kb.zenMode), 'Toggle Zen distraction-free reading mode'],
        [`${formatBinding(kb.peekColors)} (Hold)`, 'Peek original PDF colors in Smart Dark mode'],
        [`${formatBinding(kb.prevPage)} / ${formatBinding(kb.nextPage)}`, 'Previous / Next page'],
        [
          `${formatBinding(kb.zoomIn)} / ${formatBinding(kb.zoomOut)} / ${formatBinding(kb.fitWidth)} or Ctrl/Cmd + Wheel`,
          'Zoom In / Out / Fit Width',
        ],
      ],
    },
    {
      title: 'Page Ink & Define',
      items: [
        [formatBinding(kb.define), 'Instant Define selected text or toggle auto-define'],
        [formatBinding(kb.toggleInk), 'Toggle Page Ink Drawing mode'],
        [
          `${formatBinding(kb.drawFreehand)} / ${formatBinding(kb.drawArrow)} / ${formatBinding(kb.drawLine)} / ${formatBinding(kb.drawRect)} / ${formatBinding(kb.drawEllipse)} / ${formatBinding(kb.drawText)} / ${formatBinding(kb.drawEraser)}`,
          'Page Ink tools: Pen, Arrow, Line, Rect, Ellipse, Text, Eraser',
        ],
        ['Esc', 'Exit Ink mode, highlight mode, or active modal'],
        ['?', 'Toggle this Keyboard Shortcut Cheat Sheet'],
      ],
    },
    {
      title: 'Study Board (when Board has focus)',
      items: [
        [formatBinding(kb.openBoard), 'Toggle Split Study Board'],
        [
          `${formatBinding(kb.boardSelect)} / ${formatBinding(kb.boardPan)} / ${formatBinding(kb.boardPen)} / ${formatBinding(kb.boardRect)} / ${formatBinding(kb.boardEllipse)}`,
          'Select, Hand/Pan, Pen, Rectangle, Ellipse',
        ],
        [
          `${formatBinding(kb.boardArrow)} / ${formatBinding(kb.boardLine)} / ${formatBinding(kb.boardText)} / ${formatBinding(kb.boardSticky)} / ${formatBinding(kb.boardEraser)}`,
          'Arrow, Line, Text, Sticky Note, Eraser',
        ],
        ['Ctrl/Cmd + Wheel', 'Zoom Study Board around cursor position'],
      ],
    },
  ];

  return (
    <div className="rm-modal-backdrop" onClick={() => setShortcutsOpen(false)}>
      <div
        className="rm-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid var(--rm-border)',
          }}
        >
          <strong style={{ fontSize: 15, fontFamily: 'var(--rm-font-display)' }}>
            Keyboard Shortcuts
          </strong>
          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            onClick={() => setShortcutsOpen(false)}
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: 16, overflowY: 'auto', display: 'grid', gap: 18 }}>
          {groups.map((group) => (
            <div key={group.title}>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--rm-muted)', marginBottom: 8 }}>
                {group.title.toUpperCase()}
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                {group.items.map(([keys, desc]) => (
                  <div
                    key={keys + desc}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '6px 10px',
                      borderRadius: 6,
                      background: 'var(--rm-paper)',
                      border: '1px solid var(--rm-border)',
                    }}
                  >
                    <span style={{ fontSize: 13 }}>{desc}</span>
                    <kbd className="rm-kbd">{keys}</kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
