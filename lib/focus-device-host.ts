// Selectively ported from doremy1203/doremy.float.phone (AGPL-3.0).
import type { InstalledCustomApp } from "./custom-app-types";
import { sendShellNotification } from "./shell-notify";
import { captureScreenshot } from "./screenshot/bridge";
import { requestCheckIn } from "./screenshot/checkin";
import { storeMediaBase64 } from "./media-cache-storage";
import { requestBackgroundChatReply } from "./follow-up-service";
import { loadChatSessions, pushChatMessage } from "./chat-storage";
import { ownsFocusDnd, rememberFocusDnd, rememberFocusLockSchedule, isFocusDeviceLockEnabled } from "./focus-permissions";
const cleanText = (value: unknown, limit: number) => String(value ?? "").replace(/\u0000/g, "").trim().slice(0, limit);
import { setAlarm as shellSetAlarm, setBrightness as shellSetBrightness, setDnd as shellSetDnd,
  listInstalledApps, foregroundApp as shellForegroundApp, foregroundPackagesSince as shellForegroundPackagesSince,
  focusLockStart as shellFocusLockStart, focusLockUpdate as shellFocusLockUpdate, focusLockStop as shellFocusLockStop, focusLockStatus as shellFocusLockStatus,
  focusLockSchedule as shellFocusLockSchedule, focusLockScheduleCancel as shellFocusLockScheduleCancel,
  focusWidgetUpdate as shellFocusWidgetUpdate, focusWidgetPin as shellFocusWidgetPin,
  focusOverlayUpdate as shellFocusOverlayUpdate, focusOverlayStop as shellFocusOverlayStop,
  focusOverlayConsumeEvents as shellFocusOverlayConsumeEvents,
  consumeScheduledFocus as shellConsumeScheduledFocus,
  appLockStart as shellAppLockStart, appLockStop as shellAppLockStop, appLockStatus as shellAppLockStatus,
  focusLockTaLine as shellFocusLockTaLine, isDeviceAdminActive as shellIsDeviceAdminActive,
  requestDeviceAdmin as shellRequestDeviceAdmin,
  focusLockPendingApply as shellFocusLockPendingApply,
  scheduleFocusPassCheckIn as shellScheduleFocusPassCheckIn, cancelFocusPassCheckIn as shellCancelFocusPassCheckIn,
  canDrawOverlay as shellCanDrawOverlay, requestOverlayPermission as shellRequestOverlayPermission } from "./device-action/bridge";
export function runCustomAppDeviceAlarmSet(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  const hour = Number(record.hour);
  const minute = Number(record.minute);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error("device.alarm.set 需要 hour(0-23) 与 minute(0-59)。");
  }
  const message = cleanText(record.message, 60) || "专注开始";
  const result = shellSetAlarm(hour, minute, message);
  return result.ok
    ? { ok: true }
    : { ok: false, reason: result.reason || "当前环境无法设置系统闹钟", needPermission: result.needPermission };
}

/**
 * 落一条真正的系统通知（APK 通知栏/锁屏可见）。与 notifications.create 的分工：
 * 后者只进小手机应用内通知中心，页面冻结时用户根本看不到；本动作经壳原生渠道发出，
 * 是「预约到点/催促」这类强提醒的可靠路径。网页/无壳环境静默 no-op（ok:false）。
 */
export function runCustomAppShellNotify(record: Record<string, unknown>): Record<string, unknown> {
  const title = cleanText(record.title, 80) || "小手机";
  const body = cleanText(record.body ?? record.message, 300);
  const sessionId = cleanText(record.sessionId, 120) || undefined;
  const avatar = typeof record.avatarUrl === "string" ? record.avatarUrl : undefined;
  const sent = sendShellNotification(title, body, avatar, sessionId);
  return { ok: sent, channel: "shell" };
}

/** L1 提醒锁：切勿扰（壳 ACTION setDnd）。网页/无壳返回 ok:false 由调用方降级。 */
export async function runCustomAppDeviceDnd(_app: InstalledCustomApp, record: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!isFocusDeviceLockEnabled() && record.on !== false) return { ok: false, reason: "请先在设置 → 开屏与锁屏中开启允许专注锁应用" };
  // Upstream calls off during startup cleanup. Do not clear the user's own DND.
  if (record.on === false && !ownsFocusDnd()) return { ok: true, unchanged: true };
  const result = shellSetDnd(record.on !== false, Number(record.until) || 0);
  if (result.ok) await rememberFocusDnd(record.on !== false);
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "当前环境不支持勿扰切换", needPermission: result.needPermission };
}

/** L1 提醒锁：调屏幕亮度（0-255）。预留接口，锁机里程碑按需使用。 */
export function runCustomAppDeviceBrightness(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  const level = Math.max(0, Math.min(255, Math.round(Number(record.level) || 0)));
  const result = shellSetBrightness(level);
  return result.ok ? { ok: true, level } : { ok: false, reason: result.reason || "当前环境不支持亮度调节", needPermission: result.needPermission };
}

/** L2 看守锁：已安装应用清单（白名单选择器）。 */
export function runCustomAppDeviceAppsList(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  const result = listInstalledApps();
  return result.ok ? { ok: true, apps: result.apps } : { ok: false, apps: [], reason: result.reason || "当前环境不支持应用列表" };
}

/** 当前前台应用（专注白名单离开豁免）。 */
export function runCustomAppDeviceForegroundApp(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  const result = shellForegroundApp();
  return result.ok
    ? { ok: true, package: result.package, label: result.label }
    : { ok: false, reason: result.reason || "当前环境不支持读取前台应用", needPermission: result.needPermission };
}

/** 长时段定时锁机：原生闹钟到点自行启动，Float 没开也能锁。 */
export async function runCustomAppDeviceLockSchedule(_app: InstalledCustomApp, record: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!isFocusDeviceLockEnabled()) return { ok: false, reason: "请先在设置 → 开屏与锁屏中开启允许专注锁应用" };
  const result = shellFocusLockSchedule({
    id: cleanText(record.id, 120),
    startAt: Number(record.startAt) || 0,
    endAt: Number(record.endAt) || 0,
    packages: typeof record.packages === "string" ? record.packages : JSON.stringify(record.packages || []),
    taLine: cleanText(record.taLine, 400),
    charName: cleanText(record.charName, 80),
    dnd: record.dnd === true,
    task: cleanText(record.task, 80),
    charIds: typeof record.charIds === "string" ? record.charIds : JSON.stringify(record.charIds || []),
    minutes: Math.max(1, Math.min(600, Number(record.minutes) || 25)),
  });
  if (result.ok) await rememberFocusLockSchedule(cleanText(record.id, 120));
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "定时锁机排程失败" };
}

export async function runCustomAppDeviceLockScheduleCancel(_app: InstalledCustomApp, record: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = shellFocusLockScheduleCancel(cleanText(record.id, 120));
  if (result.ok) await rememberFocusLockSchedule(cleanText(record.id, 120), true);
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "取消定时锁机失败" };
}

export function runCustomAppAppLockStart(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  if (!isFocusDeviceLockEnabled()) return { ok: false, reason: "请先在设置 → 开屏与锁屏中开启允许专注锁应用" };
  const result = shellAppLockStart({
    target: cleanText(record.target, 160),
    label: cleanText(record.label, 80),
    charId: cleanText(record.charId, 120),
    charName: cleanText(record.charName, 80),
    avatar: typeof record.avatar === "string" ? record.avatar : "",
    style: record.style && typeof record.style === "object" ? record.style as Record<string, unknown> : {},
    durationMinutes: Math.max(1, Math.min(360, Number(record.durationMinutes) || 30)),
    sessionId: cleanText(record.sessionId, 120),
  });
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "小手段启动失败" };
}

export function runCustomAppAppLockStop(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  const result = shellAppLockStop();
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "小手段停止失败" };
}

export function runCustomAppAppLockStatus(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  return shellAppLockStatus() as unknown as Record<string, unknown>;
}

export function runCustomAppScheduledFocusConsume(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  const result = shellConsumeScheduledFocus();
  return result.ok ? { ok: true, record: result.record } : { ok: false, reason: result.reason || "定时专注补录读取失败" };
}

/** 离开专注页面期间的应用轨迹（白名单豁免）。 */
export function runCustomAppDeviceForegroundTrace(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  const startMs = Number(record.startMs) || (Date.now() - 15 * 60_000);
  const result = shellForegroundPackagesSince(startMs);
  return result.ok
    ? { ok: true, packages: result.packages }
    : { ok: false, packages: [], reason: result.reason || "当前环境不支持读取应用轨迹", needPermission: result.needPermission };
}

/** L2 看守锁：启动壳侧轮询封锁。 */
export function runCustomAppDeviceLockStart(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  if (!isFocusDeviceLockEnabled()) return { ok: false, reason: "请先在设置 → 开屏与锁屏中开启允许专注锁应用" };
  let packages: string[] = [];
  try {
    const raw = record.packages;
    const arr = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (Array.isArray(arr)) packages = arr.map(item => cleanText(item, 160)).filter(Boolean);
  } catch { }
  const until = Number(record.until) || (Date.now() + 2 * 3600_000);
  const result = shellFocusLockStart(packages, until);
  return result.ok ? { ok: true, until } : { ok: false, reason: result.reason || "当前环境不支持看守锁" };
}

/** L2 看守锁：更新白名单/截止时间，不重置本轮倒计时。 */
export function runCustomAppDeviceLockUpdate(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  if (!isFocusDeviceLockEnabled()) return { ok: false, reason: "请先在设置 → 开屏与锁屏中开启允许专注锁应用" };
  let packages: string[] = [];
  try {
    const raw = record.packages;
    const arr = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (Array.isArray(arr)) packages = arr.map(item => cleanText(item, 160)).filter(Boolean);
  } catch { }
  const until = Number(record.until) || (Date.now() + 2 * 3600_000);
  const result = shellFocusLockUpdate(packages, until);
  return result.ok ? { ok: true, until } : { ok: false, reason: result.reason || "当前环境不支持即时更新看守锁" };
}

/** L2 看守锁：停止。 */
export function runCustomAppDeviceLockStop(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  const result = shellFocusLockStop();
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "当前环境不支持看守锁" };
}

/** 截屏：直接返回当前屏幕的 data URL，供查岗自证等场景使用。 */
export async function runCustomAppDeviceScreenshot(): Promise<Record<string, unknown>> {
  const captured = await captureScreenshot();
  if (!captured.ok) return { ok: false, reason: captured.reason };
  return {
    ok: true,
    dataUrl: `data:image/png;base64,${captured.base64}`,
    width: captured.width,
    height: captured.height,
    bytes: captured.bytes,
  };
}

/** L2 看守锁：状态。 */
export function runCustomAppDeviceLockStatus(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  const result = shellFocusLockStatus();
  return { ...result };
}

/** 专注倒计时桌面组件：推会话状态。 */
/** 专注悬浮胶囊：网页快照 → 原生悬浮层。 */
export function runCustomAppFocusOverlayUpdate(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  const payload = record.state && typeof record.state === "object" ? record.state as Record<string, unknown> : record;
  const result = shellFocusOverlayUpdate(payload);
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "专注悬浮层更新失败" };
}

export function runCustomAppFocusOverlayStop(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  const result = shellFocusOverlayStop();
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "专注悬浮层关闭失败" };
}

export function runCustomAppFocusOverlayEvents(_app: InstalledCustomApp, record: Record<string, unknown> = {}): Record<string, unknown> {
  void record;
  return { ok: true, events: shellFocusOverlayConsumeEvents() };
}

export function runCustomAppFocusWidgetUpdate(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  const result = shellFocusWidgetUpdate(cleanText(record.json, 4000) || "{}");
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "当前环境不支持专注组件" };
}

/** 专注倒计时桌面组件：拉起「添加到桌面」引导。 */
export function runCustomAppFocusWidgetPin(_app: InstalledCustomApp, _record?: Record<string, unknown>): Record<string, unknown> {
  if (_app.id && _record && Object.keys(_record).length > 0) { /* 占位：签名与调用点对齐 */ }
  const result = shellFocusWidgetPin();
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "当前环境不支持添加组件" };
}

/** 看守锁覆盖页 TA 提醒线。 */
export function runCustomAppDeviceLockTaLine(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  const result = shellFocusLockTaLine(cleanText(record.taLine, 200), cleanText(record.charName, 60));
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "当前环境不支持" };
}

/** L3：设备管理员状态。 */
export function runCustomAppDeviceAdminStatus(_app: InstalledCustomApp, _record?: Record<string, unknown>): Record<string, unknown> {
  if (_app.id && _record && Object.keys(_record).length > 0) { /* 占位：签名与调用点对齐 */ }
  return { ok: true, active: shellIsDeviceAdminActive() };
}

/** L3：引导激活设备管理员。 */
export function runCustomAppDeviceAdminRequest(_app: InstalledCustomApp, _record?: Record<string, unknown>): Record<string, unknown> {
  if (!isFocusDeviceLockEnabled()) return { ok: false, reason: "请先在设置 → 开屏与锁屏中开启允许专注锁应用" };
  if (_app.id && _record && Object.keys(_record).length > 0) { /* 占位：签名与调用点对齐 */ }
  const result = shellRequestDeviceAdmin();
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "无法跳转系统页" };
}

/** 查岗 v2：壳侧截当前屏（复用查岗授权链，结果经 checkIn 事件回推）。
 *  自定义 APP 发起的查岗也要把图送进聊天室，否则用户同意给看后没人接。
 *  返回的 base64 不回传给 APP，避免 APP 自己保存/上传屏幕内容。 */
export async function runCustomAppDeviceCheckinRequest(_app: InstalledCustomApp, record: Record<string, unknown>): Promise<Record<string, unknown>> {
  const characterId = cleanText(record.characterId, 120);
  if (!characterId) return { ok: false, reason: "查岗缺少 characterId" };
  const name = cleanText(record.name, 80) || "TA";
  const avatar = typeof record.avatar === "string" ? record.avatar : "";
  let outcome: Awaited<ReturnType<typeof requestCheckIn>>;
  try {
    outcome = await requestCheckIn(characterId, name, avatar);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "查岗请求失败" };
  }
  const sessionId = loadChatSessions()
    .filter(session => !session.isGroup && session.contactId === characterId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id ?? "";
  if (outcome.accepted && outcome.base64) {
    try {
      if (outcome.reply && sessionId) {
        pushChatMessage({ sessionId, role: "user", content: outcome.reply, status: "sent" });
      }
      if (sessionId) {
        pushChatMessage({
          sessionId,
          role: "system",
          content: `[${name}想看看你现在在做什么，你把屏幕给它看了]`,
          status: "sent",
        });
        const stored = await storeMediaBase64(outcome.base64, "image/png");
        pushChatMessage({
          sessionId,
          role: "user",
          content: "",
          mediaType: "image",
          mediaUrl: stored.ref,
          mediaData: { label: "通行证查岗自证" },
          status: "sent",
        });
        void requestBackgroundChatReply(sessionId, {
          ephemeralSystemNote: "用户已同意本次专注查岗，请根据刚发来的截图自然回应。",
        }).catch(() => undefined);
      }
      return { ok: true, accepted: true };
    } catch {
      return { ok: false, reason: "图片没能保存，这次没发出去" };
    }
  }
  if (outcome.reply && sessionId) {
    pushChatMessage({ sessionId, role: "user", content: outcome.reply, status: "sent" });
  }
  if (sessionId) {
    const reason = "reason" in outcome ? outcome.reason : "unknown";
    const declined = reason === "user_rejected";
    const timedOut = reason === "timeout";
    const note = declined
      ? `[${name}想看看你现在在做什么，你没有给它看${outcome.reply ? "，但回了一句话" : ""}]`
      : timedOut
        ? `[${name}想看看你现在在做什么，你没有回应]`
        : `[${name}想看看你现在的屏幕，但没能截到（${reason}）]`;
    pushChatMessage({ sessionId, role: "system", content: note, status: "sent" });
    const guidanceKind = declined ? "declined" : timedOut ? "timeout" : "failed";
    void requestBackgroundChatReply(sessionId, {
      ephemeralSystemNote: `本次专注查岗状态：${guidanceKind}，请自然回应。`,
    }).catch(() => undefined);
  }
  return { ok: true, accepted: false, reason: "reason" in outcome ? outcome.reason : "unknown" };
}

/** 原生定时查岗：排程（进程被杀也弹）。 */
export function runCustomAppDeviceFocusPassCheckInSchedule(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  const result = shellScheduleFocusPassCheckIn({
    passId: cleanText(record.passId, 120),
    app: cleanText(record.app, 120),
    characterId: cleanText(record.characterId, 120),
    name: cleanText(record.name, 80) || "TA",
    avatar: typeof record.avatar === "string" ? record.avatar : "",
    dueAt: Number(record.dueAt) || 0,
  });
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "原生查岗闹钟排程失败" };
}

export function runCustomAppDeviceFocusPassCheckInCancel(_app: InstalledCustomApp, record: Record<string, unknown>): Record<string, unknown> {
  const result = shellCancelFocusPassCheckIn(cleanText(record.passId, 120));
  return result.ok ? { ok: true } : { ok: false, reason: result.reason || "取消原生查岗闹钟失败" };
}

/** 拦截页留下的待处理申请（页面轮询取走 → 打开申请单）。 */
export function runCustomAppDeviceLockPendingApply(app: InstalledCustomApp, record?: Record<string, unknown>): Record<string, unknown> {
  void app; void record;
  const pending = shellFocusLockPendingApply();
  return pending ? { ok: true, pkg: pending.pkg, label: pending.label } : { ok: false };
}

/** 悬浮窗权限状态（L2/L3 覆盖页前置）。 */
export function runCustomAppDeviceOverlayStatus(app: InstalledCustomApp, record?: Record<string, unknown>): Record<string, unknown> {
  void app; void record;
  return { ok: true, granted: shellCanDrawOverlay() };
}

/** 拉起悬浮窗授权页。 */
export function runCustomAppDeviceOverlayRequest(app: InstalledCustomApp, record?: Record<string, unknown>): Record<string, unknown> {
  void app; void record;
  shellRequestOverlayPermission();
  return { ok: true };
}
