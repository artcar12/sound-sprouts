/**
 * One signal for "something about attempt delivery changed" (a queue saved, a post answered,
 * an end was stored or sent), so the sync indicator re-reads its state (SPEC 19.1). Other tabs
 * are heard through the `storage` event instead.
 */

const listeners = new Set<() => void>();

export function emitSyncChange(): void {
  listeners.forEach((fn) => fn());
}

export function onSyncChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
