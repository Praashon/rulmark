export interface ImageBitmapLike {
  readonly width: number;
  readonly height: number;
  close(): void;
}

export interface ImageBitmapLRUOptions {
  maxBytes: number;
  maxEntries?: number;
}

interface CacheEntry<T extends ImageBitmapLike> {
  bitmap: T;
  bytes: number;
}

export function estimateBitmapBytes(bitmap: Pick<ImageBitmapLike, 'width' | 'height'>): number {
  const width = Math.max(0, Math.floor(bitmap.width));
  const height = Math.max(0, Math.floor(bitmap.height));
  return width * height * 4;
}

function safeCloseBitmap(bitmap: ImageBitmapLike | undefined): void {
  if (!bitmap) {
    return;
  }
  try {
    if (typeof bitmap.close === 'function') {
      bitmap.close();
    }
  } catch {
  }
}

export class ImageBitmapLRU<T extends ImageBitmapLike = ImageBitmap> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private totalBytesValue = 0;
  private maxBytesValue: number;
  private maxEntriesValue: number | undefined;

  constructor(options: number | ImageBitmapLRUOptions) {
    if (typeof options === 'number') {
      this.maxBytesValue = Math.max(0, options);
      this.maxEntriesValue = undefined;
    } else {
      this.maxBytesValue = Math.max(0, options.maxBytes);
      this.maxEntriesValue =
        options.maxEntries !== undefined ? Math.max(0, options.maxEntries) : undefined;
    }
  }

  get totalBytes(): number {
    return this.totalBytesValue;
  }

  get maxBytes(): number {
    return this.maxBytesValue;
  }

  get size(): number {
    return this.entries.size;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  keys(): string[] {
    return Array.from(this.entries.keys());
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.bitmap;
  }

  peek(key: string): T | undefined {
    return this.entries.get(key)?.bitmap;
  }

  set(key: string, bitmap: T): boolean {
    const bytes = estimateBitmapBytes(bitmap);
    const existing = this.entries.get(key);

    if (existing) {
      this.totalBytesValue = Math.max(0, this.totalBytesValue - existing.bytes);
      this.entries.delete(key);
      if (existing.bitmap !== bitmap) {
        safeCloseBitmap(existing.bitmap);
      }
    }

    if (this.maxEntriesValue === 0 || bytes > this.maxBytesValue) {
      safeCloseBitmap(bitmap);
      return false;
    }

    this.entries.set(key, { bitmap, bytes });
    this.totalBytesValue += bytes;
    this.evictToBudget();
    return true;
  }

  delete(key: string): boolean {
    const existing = this.entries.get(key);
    if (!existing) {
      return false;
    }
    this.entries.delete(key);
    this.totalBytesValue = Math.max(0, this.totalBytesValue - existing.bytes);
    safeCloseBitmap(existing.bitmap);
    return true;
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      safeCloseBitmap(entry.bitmap);
    }
    this.entries.clear();
    this.totalBytesValue = 0;
  }

  setLimits(options: Partial<ImageBitmapLRUOptions>): void {
    if (options.maxBytes !== undefined) {
      this.maxBytesValue = Math.max(0, options.maxBytes);
    }
    if ('maxEntries' in options) {
      this.maxEntriesValue =
        options.maxEntries !== undefined ? Math.max(0, options.maxEntries) : undefined;
    }
    this.evictToBudget();
  }

  private evictToBudget(): void {
    while (
      this.entries.size > 0 &&
      (this.totalBytesValue > this.maxBytesValue ||
        (this.maxEntriesValue !== undefined && this.entries.size > this.maxEntriesValue))
    ) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.delete(oldestKey);
    }
  }
}
