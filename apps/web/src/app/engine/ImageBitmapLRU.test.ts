import { describe, expect, it, vi } from 'vitest';
import {
  estimateBitmapBytes,
  ImageBitmapLRU,
  type ImageBitmapLike,
} from './ImageBitmapLRU.js';

interface MockBitmap extends ImageBitmapLike {
  close: ReturnType<typeof vi.fn>;
}

function makeBitmap(width: number, height: number): MockBitmap {
  return {
    width,
    height,
    close: vi.fn(),
  };
}

describe('ImageBitmapLRU', () => {
  it('computes RGBA byte weight as width * height * 4', () => {
    const bmp = makeBitmap(100, 50);
    expect(estimateBitmapBytes(bmp)).toBe(20_000);
  });

  it('evicts least-recently-used bitmaps when exceeding byte cap and closes them', () => {
    const cache = new ImageBitmapLRU<MockBitmap>({ maxBytes: 90_000 });
    const b1 = makeBitmap(100, 100);
    const b2 = makeBitmap(100, 100);
    const b3 = makeBitmap(100, 100);

    expect(cache.set('p1', b1)).toBe(true);
    expect(cache.set('p2', b2)).toBe(true);
    expect(cache.totalBytes).toBe(80_000);

    expect(cache.get('p1')).toBe(b1);

    expect(cache.set('p3', b3)).toBe(true);
    expect(cache.has('p2')).toBe(false);
    expect(cache.has('p1')).toBe(true);
    expect(cache.has('p3')).toBe(true);
    expect(cache.totalBytes).toBe(80_000);

    expect(b2.close).toHaveBeenCalledTimes(1);
    expect(b1.close).not.toHaveBeenCalled();
    expect(b3.close).not.toHaveBeenCalled();
  });

  it('closes old bitmap on overwrite with a different instance, delete, and clear', () => {
    const cache = new ImageBitmapLRU<MockBitmap>(100_000);
    const b1 = makeBitmap(50, 50);
    const b1Updated = makeBitmap(60, 60);
    const b2 = makeBitmap(40, 40);

    cache.set('a', b1);
    cache.set('a', b1);
    expect(b1.close).not.toHaveBeenCalled();

    cache.set('a', b1Updated);
    expect(b1.close).toHaveBeenCalledTimes(1);
    expect(cache.totalBytes).toBe(60 * 60 * 4);

    cache.set('b', b2);
    expect(cache.delete('a')).toBe(true);
    expect(b1Updated.close).toHaveBeenCalledTimes(1);
    expect(cache.totalBytes).toBe(40 * 40 * 4);

    cache.clear();
    expect(b2.close).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(0);
    expect(cache.totalBytes).toBe(0);
  });

  it('rejects and closes bitmaps larger than maxBytes and enforces maxEntries', () => {
    const cache = new ImageBitmapLRU<MockBitmap>({
      maxBytes: 100_000,
      maxEntries: 2,
    });
    const oversized = makeBitmap(200, 200);
    expect(cache.set('huge', oversized)).toBe(false);
    expect(oversized.close).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(0);

    const s1 = makeBitmap(10, 10);
    const s2 = makeBitmap(10, 10);
    const s3 = makeBitmap(10, 10);
    cache.set('1', s1);
    cache.set('2', s2);
    cache.set('3', s3);

    expect(cache.size).toBe(2);
    expect(cache.has('1')).toBe(false);
    expect(s1.close).toHaveBeenCalledTimes(1);

    cache.setLimits({ maxEntries: 1 });
    expect(cache.size).toBe(1);
    expect(s2.close).toHaveBeenCalledTimes(1);
    expect(cache.has('3')).toBe(true);
  });
});
