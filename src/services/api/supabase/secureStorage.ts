export interface KeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/**
 * Supabase auth storage on top of expo-secure-store. Sessions can exceed SecureStore per-value
 * limits, so values are split in chunks: `<key>.n` holds the count, `<key>.<i>` the pieces.
 */
export class ChunkedSecureStorage {
  constructor(
    private readonly store: KeyValueStore,
    private readonly chunkSize = 1000,
  ) {}

  async getItem(key: string): Promise<string | null> {
    const count = await this.count(key);
    if (count === null) return null;
    const parts: string[] = [];
    for (let i = 0; i < count; i++) {
      const part = await this.store.getItemAsync(`${key}.${i}`);
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join('');
  }

  async setItem(key: string, value: string): Promise<void> {
    await this.removeItem(key);
    const chunks: string[] = [];
    for (let i = 0; i < value.length; i += this.chunkSize) {
      chunks.push(value.slice(i, i + this.chunkSize));
    }
    for (let i = 0; i < chunks.length; i++) await this.store.setItemAsync(`${key}.${i}`, chunks[i]);
    // Written last: a crash mid-write leaves no readable (corrupt) value.
    await this.store.setItemAsync(`${key}.n`, String(chunks.length));
  }

  async removeItem(key: string): Promise<void> {
    const count = await this.count(key);
    await this.store.deleteItemAsync(`${key}.n`);
    for (let i = 0; i < (count ?? 0); i++) await this.store.deleteItemAsync(`${key}.${i}`);
  }

  private async count(key: string): Promise<number | null> {
    const raw = await this.store.getItemAsync(`${key}.n`);
    const n = raw === null ? NaN : Number.parseInt(raw, 10);
    return Number.isInteger(n) && n >= 0 ? n : null;
  }
}
