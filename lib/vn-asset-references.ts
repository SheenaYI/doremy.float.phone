import { kvEntries, isKvHydrated } from './kv-db';
/** Keep shared images, including calendar theme-asset:// URLs and custom settings. */
export function hasVnAssetReference(assetId: string): boolean {
    if (!assetId || !isKvHydrated()) return true;
    return kvEntries().some(({ value }) => value.includes(assetId));
}
