import { ChunkedSecureStorage, type KeyValueStore } from './secureStorage';

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItemAsync: async (k) => data.get(k) ?? null,
    setItemAsync: async (k, v) => {
      data.set(k, v);
    },
    deleteItemAsync: async (k) => {
      data.delete(k);
    },
  };
}

describe('ChunkedSecureStorage', () => {
  it('returns null for a missing key', async () => {
    expect(await new ChunkedSecureStorage(memoryStore(), 10).getItem('k')).toBeNull();
  });

  it('round-trips a value larger than the chunk size', async () => {
    const store = memoryStore();
    const s = new ChunkedSecureStorage(store, 10);
    const value = 'x'.repeat(95);
    await s.setItem('sb-token', value);
    expect(await s.getItem('sb-token')).toBe(value);
    expect([...store.data.values()].every((v) => v.length <= 10)).toBe(true);
  });

  it('never stores a value in one piece beyond the chunk limit', async () => {
    const store = memoryStore();
    await new ChunkedSecureStorage(store, 4).setItem('k', 'abcdefghij');
    expect(Math.max(...[...store.data.values()].map((v) => v.length))).toBeLessThanOrEqual(4);
  });

  it('cleans up stale chunks when the value shrinks', async () => {
    const store = memoryStore();
    const s = new ChunkedSecureStorage(store, 5);
    await s.setItem('k', 'x'.repeat(30));
    await s.setItem('k', 'short');
    expect(await s.getItem('k')).toBe('short');
    expect(store.data.size).toBe(2); // one chunk + count
  });

  it('removes everything on removeItem', async () => {
    const store = memoryStore();
    const s = new ChunkedSecureStorage(store, 5);
    await s.setItem('k', 'x'.repeat(30));
    await s.removeItem('k');
    expect(store.data.size).toBe(0);
    expect(await s.getItem('k')).toBeNull();
  });

  it('treats a partially written value as missing', async () => {
    const store = memoryStore();
    const s = new ChunkedSecureStorage(store, 5);
    await s.setItem('k', 'x'.repeat(30));
    store.data.delete('k.2');
    expect(await s.getItem('k')).toBeNull();
  });
});
