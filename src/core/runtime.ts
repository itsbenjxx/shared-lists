/** Injected sources of non-determinism (ids, clock) so domain code stays testable. */
export interface RuntimeDeps {
  newId: () => string;
  now: () => string;
}
