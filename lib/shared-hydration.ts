const pending = new Map<string, Promise<void>>();

/** Import-time startup, desktop services and an app can request the same table
 * simultaneously. Read once and let every caller await the complete result. */
export function runSharedHydration(id: string, task: () => Promise<void>): Promise<void> {
  const existing = pending.get(id);
  if (existing) return existing;
  const promise = Promise.resolve().then(task).finally(() => {
    if (pending.get(id) === promise) pending.delete(id);
  });
  pending.set(id, promise);
  return promise;
}
