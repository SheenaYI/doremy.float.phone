// Keep prewarming and next/dynamic on one promise. Only transient chunk download
// failures are retried; a module's programming errors must reach its boundary.
const modules = new Map<string, Promise<unknown>>();

export function isAppChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return /ChunkLoadError|Loading (?:CSS )?chunk|Failed to (?:fetch|load) dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(message);
}

export function loadAppModule<T>(id: string, loader: () => Promise<T>): Promise<T> {
  const current = modules.get(id);
  if (current) return current as Promise<T>;
  const promise = (async () => {
    for (let attempt = 0; ; attempt += 1) {
      try { return await loader(); }
      catch (error) {
        if (!isAppChunkLoadError(error) || attempt >= 2) throw error;
        await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 400 : 1200));
      }
    }
  })();
  modules.set(id, promise);
  void promise.catch(() => { if (modules.get(id) === promise) modules.delete(id); });
  return promise;
}
