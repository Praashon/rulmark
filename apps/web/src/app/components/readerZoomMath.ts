export interface ContinuousZoomAnchor {
  pageIndex: number;
  pageFractionY: number;
  pageFractionX: number;
  anchorX: number;
  anchorY: number;
}

export function captureContinuousAnchor(
  scrollTop: number,
  scrollLeft: number,
  scrollWidth: number,
  _clientWidth: number,
  padTop: number,
  pageWidth: number,
  pageHeight: number,
  pageGap: number,
  pageCount: number,
  anchorX: number,
  anchorY: number,
): ContinuousZoomAnchor {
  const safePageW = Math.max(1, pageWidth);
  const safePageH = Math.max(1, pageHeight);
  const stride = Math.max(1, safePageH + pageGap);
  const contentY = Math.max(0, scrollTop + anchorY - padTop);
  const rawIdx = Math.floor(contentY / stride);
  const pageIndex = Math.max(0, Math.min(Math.max(0, pageCount - 1), rawIdx));
  const offsetInPage = contentY - pageIndex * stride;
  const pageFractionY = Math.max(0, Math.min(1.1, offsetInPage / safePageH));
  const pageLeft = Math.max(0, (scrollWidth - safePageW) / 2);
  const pageFractionX = (scrollLeft + anchorX - pageLeft) / safePageW;

  return {
    pageIndex,
    pageFractionY,
    pageFractionX,
    anchorX,
    anchorY,
  };
}

export function restoreContinuousAnchor(
  anchor: ContinuousZoomAnchor,
  newPageWidth: number,
  newPageHeight: number,
  pageGap: number,
  padTop: number,
  newScrollWidth: number,
  clientWidth: number,
  clientHeight: number,
  newTotalHeight: number,
): { scrollTop: number; scrollLeft: number } {
  const safePageW = Math.max(1, newPageWidth);
  const safePageH = Math.max(1, newPageHeight);
  const newStride = Math.max(1, safePageH + pageGap);
  const newContentY = anchor.pageIndex * newStride + anchor.pageFractionY * safePageH;
  const maxScrollTop = Math.max(0, newTotalHeight + padTop * 2 - clientHeight);
  const scrollTop = Math.max(0, Math.min(maxScrollTop, padTop + newContentY - anchor.anchorY));

  const newPageLeft = Math.max(0, (newScrollWidth - safePageW) / 2);
  const maxScrollLeft = Math.max(0, newScrollWidth - clientWidth);
  const scrollLeft = Math.max(
    0,
    Math.min(maxScrollLeft, newPageLeft + anchor.pageFractionX * safePageW - anchor.anchorX),
  );

  return { scrollTop, scrollLeft };
}
