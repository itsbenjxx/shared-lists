import { useStore } from 'zustand';
import type { SessionState, SessionStore } from './session';

let store: SessionStore | null = null;

/** Called once by the composition root (src/core/bootstrap.ts). */
export function provideSessionStore(s: SessionStore): void {
  store = s;
}

export function useSession<T>(selector: (state: SessionState) => T): T {
  if (!store) throw new Error('Session store not provided');
  return useStore(store, selector);
}

/** Null while signed out; screens in the signed-in area can rely on it being set. */
export function useRuntime() {
  return useSession((s) => s.runtime);
}
