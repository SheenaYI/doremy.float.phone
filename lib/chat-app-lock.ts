import { getChatAppLockApps, startChatAppLock, stopChatAppLock } from "./device-action/bridge";
import type { DeviceActionResult } from "./device-action/types";
import { isFocusDeviceLockEnabled } from "./focus-permissions";
import { kvGet, kvSet, registerKvMigration } from "./kv-db";

const TARGET_KEY = "ai_phone_chat_app_lock_target_v1";
registerKvMigration(TARGET_KEY);

export function loadChatAppLockTarget(): string {
    return kvGet(TARGET_KEY) || "";
}

export function saveChatAppLockTarget(target: string): void {
    if (loadChatAppLockTarget() !== target) stopChatAppLock();
    kvSet(TARGET_KEY, target);
}

export function runChatAppLock(args: Record<string, unknown>): DeviceActionResult {
    if (!isFocusDeviceLockEnabled()) {
        return { ok: false, reason: "请先在设置 → 操作设备中开启「允许专注锁应用」" };
    }
    const target = loadChatAppLockTarget();
    if (!target) return { ok: false, reason: "请先在聊天工具箱 → 锁应用中选择应用" };

    const minutes = args.minutes ?? 25;
    if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 120) {
        return { ok: false, reason: "锁定时长须为 1–120 的整数分钟" };
    }
    const apps = getChatAppLockApps();
    if (!apps.ok) return { ok: false, reason: apps.reason || "当前环境不支持应用锁" };
    if (!apps.apps.some(app => app.package === target)) {
        return { ok: false, reason: "所选应用未安装或不支持锁定，请重新选择" };
    }
    return startChatAppLock(target, minutes);
}
