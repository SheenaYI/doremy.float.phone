import { listStorageTree, putObject } from "./storage-client";
import type { CloudBackupConfig } from "./config";

/** Per-run accounting includes existing objects in the entire backup bucket,
 * including old uploads. It cannot reserve quota across devices or other buckets. */
export async function createBackupWriter(config: CloudBackupConfig) {
  const objects = await listStorageTree(config);
  const sizes = new Map<string, number>();
  for (const item of objects) {
    if (!Number.isFinite(item.size) || item.size < 0) throw new Error("云端文件大小异常，已停止新增上传。");
    sizes.set(item.path, item.size);
  }
  let used = [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0);
  const configured = Number(config.maxStorageMiB);
  const limitMiB = Number.isFinite(configured) && configured >= 100 ? Math.min(102400, configured) : 800;
  const limit = limitMiB * 1024 * 1024;
  return async (path: string, body: BlobPart, contentType: string) => {
    const blob = body instanceof Blob ? body : new Blob([body], { type: contentType });
    const next = used - (sizes.get(path) ?? 0) + blob.size;
    if (next > limit) {
      throw new Error(`备份桶约占 ${(used / 1024 / 1024).toFixed(1)} MiB，本次上传将超过 ${limitMiB} MiB 容量保护，已停止新增上传。本地数据与已完成备份仍保留。请检查云端占用，或开启精简媒体备份；其他桶及其他设备同时上传的用量需另行检查。`);
    }
    await putObject(config, path, blob, contentType);
    sizes.set(path, blob.size);
    used = next;
  };
}
