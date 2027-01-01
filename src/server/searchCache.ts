interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class SearchCache<T> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs = 20 * 60 * 1000, maxEntries = 200) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  get(key: string): T | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.entries.delete(key);
      return null;
    }
    // Refresh recency order for LRU eviction
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, customTtlMs?: number): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, {
      value,
      expiresAt: Date.now() + (customTtlMs ?? this.ttlMs),
    });
  }

  async getOrFetch(
    key: string,
    fetcher: () => Promise<T>,
    options: { forceRefresh?: boolean; shouldCache?: (val: T) => boolean } = {},
  ): Promise<{ value: T; fromCache: boolean }> {
    if (!options.forceRefresh) {
      const cached = this.get(key);
      if (cached !== null) {
        return { value: cached, fromCache: true };
      }
    }

    const existingFlight = this.inFlight.get(key);
    if (existingFlight) {
      const value = await existingFlight;
      return { value, fromCache: false };
    }

    const promise = (async () => {
      try {
        const result = await fetcher();
        if (!options.shouldCache || options.shouldCache(result)) {
          this.set(key, result);
        }
        return result;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    const value = await promise;
    return { value, fromCache: false };
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
  }
}
