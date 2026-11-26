import React, { useMemo } from 'react';
import {
  getEditorialSwatch,
  type BookmarkRecord,
  type HighlightRecord,
} from '@rulmark/shared';

export interface MinimapRailProps {
  pageCount: number;
  activePage: number;
  highlights: HighlightRecord[];
  bookmarks: BookmarkRecord[];
  onJumpToPage: (page: number) => void;
}

export const MinimapRail: React.FC<MinimapRailProps> = ({
  pageCount,
  activePage,
  highlights,
  bookmarks,
  onJumpToPage,
}) => {
  const safeTotal = Math.max(1, pageCount);

  const highlightTicks = useMemo(() => {
    return highlights
      .filter((h) => h.deletedAt === null)
      .map((h) => {
        const yPct = ((h.startPage - 1) / safeTotal) * 100;
        const color = h.customHex
          ? h.customHex
          : getEditorialSwatch(h.colorPresetId ?? 'amber').dotHex;
        return { id: h.id, page: h.startPage, yPct, color };
      });
  }, [highlights, safeTotal]);

  const bookmarkTicks = useMemo(() => {
    return bookmarks
      .filter((b) => b.deletedAt === null)
      .map((b) => ({
        id: b.id,
        page: b.pageNumber,
        yPct: ((b.pageNumber - 1) / safeTotal) * 100,
      }));
  }, [bookmarks, safeTotal]);

  const activePct = ((activePage - 1) / safeTotal) * 100;

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const targetPage = Math.max(1, Math.min(safeTotal, Math.round(ratio * (safeTotal - 1)) + 1));
    onJumpToPage(targetPage);
  };

  return (
    <div
      className="rm-minimap"
      onClick={handleClick}
      role="navigation"
      aria-label="Document annotation minimap"
      title={`Page ${activePage} of ${safeTotal} - click to jump`}
    >
      <svg width="100%" height="100%" preserveAspectRatio="none">
        <rect
          x="1"
          y={`${activePct}%`}
          width="16"
          height="4"
          rx="2"
          fill="var(--rm-ink)"
          opacity="0.45"
        />
        {highlightTicks.map((tick) => (
          <rect
            key={tick.id}
            x="3"
            y={`${tick.yPct}%`}
            width="9"
            height="3"
            rx="1"
            fill={tick.color}
          />
        ))}
      </svg>
      {bookmarkTicks.map((tick) => (
        <span
          key={tick.id}
          style={{
            position: 'absolute',
            right: 1,
            top: `${tick.yPct}%`,
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: 'var(--rm-accent)',
            transform: 'translateY(-50%)',
            pointerEvents: 'none',
          }}
        />
      ))}
    </div>
  );
};
