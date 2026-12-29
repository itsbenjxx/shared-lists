import { create } from 'zustand';
import type { SyncStatus } from '../services/sync/SyncCoordinator';

interface DataState {
  /** Bumped whenever local data may have changed (mutation or finished sync). */
  version: number;
  syncStatus: SyncStatus;
  bump(): void;
  setSyncStatus(status: SyncStatus): void;
}

export const useDataStore = create<DataState>((set) => ({
  version: 0,
  syncStatus: 'idle',
  bump: () => set((s) => ({ version: s.version + 1 })),
  setSyncStatus: (syncStatus) => set({ syncStatus }),
}));
