export type NativeDiagnosticSnapshot = Record<string, unknown>;

/** Read-only probes retain the actual exception; never execute an action or ask for permissions. */
export function readNativeDiagnostic(read: (() => string) | undefined): NativeDiagnosticSnapshot | null {
  if (!read) return null;
  try {
    const raw = read();
    if (!raw) return { available: false };
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("原生能力快照不是 JSON 对象");
    return value as NativeDiagnosticSnapshot;
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return { readError: true, error: message.slice(0, 500) };
  }
}

/** A failure in the general device summary does not prove an independent API has failed. */
export function nativeProbeFailed(keys: readonly string[] | undefined, snapshots: Record<string, unknown>): boolean {
  return keys?.some(key => Boolean((snapshots[key] as NativeDiagnosticSnapshot | undefined)?.readError)) ?? false;
}
