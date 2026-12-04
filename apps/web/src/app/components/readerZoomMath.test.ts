import { describe, expect, it } from 'vitest';
import { captureContinuousAnchor, restoreContinuousAnchor } from './readerZoomMath.js';

describe('readerZoomMath', () => {
  const pageGap = 20;
  const padTop = 18;
  const pageCount = 24;

  it('locks the exact page and relative vertical coordinate across multi-step zoom', () => {
    const startW = 612;
    const startH = 792;
    const stride = startH + pageGap;
    const pageIndex = 12;
    const targetYInPage = startH * 0.42;
    const anchorY = 260;
    const scrollTop = padTop + pageIndex * stride + targetYInPage - anchorY;

    const anchor = captureContinuousAnchor(
      scrollTop,
      0,
      900,
      900,
      padTop,
      startW,
      startH,
      pageGap,
      pageCount,
      450,
      anchorY,
    );

    expect(anchor.pageIndex).toBe(pageIndex);
    expect(anchor.pageFractionY).toBeCloseTo(0.42, 4);

    for (const scale of [0.55, 1.35, 2.4, 0.82]) {
      const nextW = Math.floor(612 * scale);
      const nextH = Math.floor(792 * scale);
      const nextStride = nextH + pageGap;
      const nextTotal = pageCount * nextStride;
      const nextScrollW = Math.max(900, nextW + 48);

      const restored = restoreContinuousAnchor(
        anchor,
        nextW,
        nextH,
        pageGap,
        padTop,
        nextScrollW,
        900,
        720,
        nextTotal,
      );

      const restoredContentY = restored.scrollTop + anchorY - padTop;
      const restoredIdx = Math.floor(restoredContentY / nextStride);
      const restoredFrac = (restoredContentY - restoredIdx * nextStride) / nextH;

      expect(restoredIdx).toBe(pageIndex);
      expect(restoredFrac).toBeCloseTo(0.42, 3);
    }
  });

  it('preserves active page when split board resize shrinks viewport and fit-width changes scale', () => {
    const startW = 780;
    const startH = 1009;
    const stride = startH + pageGap;
    const pageIndex = 4;
    const scrollTop = padTop + pageIndex * stride + 310 - 300;

    const anchor = captureContinuousAnchor(
      scrollTop,
      0,
      860,
      860,
      padTop,
      startW,
      startH,
      pageGap,
      pageCount,
      430,
      300,
    );

    const splitW = 410;
    const splitH = 530;
    const splitStride = splitH + pageGap;
    const restored = restoreContinuousAnchor(
      anchor,
      splitW,
      splitH,
      pageGap,
      padTop,
      480,
      460,
      720,
      pageCount * splitStride,
    );

    const verifyIdx = Math.floor((restored.scrollTop + 300 - padTop) / splitStride);
    expect(verifyIdx).toBe(pageIndex);
  });
});
