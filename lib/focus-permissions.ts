import { kvGet, kvSetAsync, registerKvMigration } from "./kv-db";
import { appLockStop, focusLockStop, focusLockScheduleCancel, setDnd, stopChatAppLock } from "./device-action/bridge";
const KEY = "ai_phone_focus_device_lock_v1";
const SCHEDULES = "ai_phone_focus_lock_schedules_v1";
const DND = "ai_phone_focus_dnd_owned_v1";
registerKvMigration(KEY);
registerKvMigration(SCHEDULES);
registerKvMigration(DND);
export const FOCUS_PERMISSION_EVENT = "float-focus-permission-updated";
export function isFocusDeviceLockEnabled(): boolean { return kvGet(KEY) === "true"; }
export function ownsFocusDnd(): boolean { return kvGet(DND) === "true"; }
function schedules(): string[] { try { const value = JSON.parse(kvGet(SCHEDULES) || "[]"); return Array.isArray(value) ? value.filter(id => typeof id === "string") : []; } catch { return []; } }
export async function rememberFocusLockSchedule(id: string, remove = false): Promise<void> { await kvSetAsync(SCHEDULES, JSON.stringify([...new Set([...schedules().filter(item => item !== id), ...(remove || !id ? [] : [id])])])); }
export async function rememberFocusDnd(on: boolean): Promise<void> { await kvSetAsync(DND, JSON.stringify(on)); }
export async function setFocusDeviceLockEnabled(enabled: boolean): Promise<void> {
  // Revocation must release active locks even if a settings write later fails.
  if (!enabled) {
    appLockStop(); focusLockStop(); stopChatAppLock();
    for (const id of schedules()) focusLockScheduleCancel(id);
    if (kvGet(DND) === "true") setDnd(false);
    await kvSetAsync(SCHEDULES, "[]"); await kvSetAsync(DND, "false");
  }
  await kvSetAsync(KEY, JSON.stringify(enabled));
  window.dispatchEvent(new Event(FOCUS_PERMISSION_EVENT));
}
