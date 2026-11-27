"use client";

// 通知栏「直接回复」的网页侧处理。
//
// 链路：用户在消息通知横幅上回一句 → 原生 NotificationReplyReceiver 落队列
//       → 戳一下页面（event=userReply）或等页面下次挂载 → 本模块拉队列 →
//         以「用户发言」写进对应会话 → 触发角色回复。
//
// 为什么由网页来写消息而不是原生直接写：聊天引擎（上下文组装、模型调用、
// 消息落库）整个跑在 WebView 的 JS 里，原生没有那套逻辑。原生只负责
// 「别把用户打的字弄丢」——这是它唯一能可靠承担的职责。

import { persistNativeChatMessage } from "./durable-chat-import";
import { loadChatMessages, loadChatSessions } from "./chat-storage";
import { requestBackgroundChatReply } from "./follow-up-service";
import { ensureShellOverlayListener, subscribeShellOverlayEvents } from "./shell-call-overlay";

type ReplyBridge = {
    consumePendingReplies?: () => string;
    peekPendingReplies?: () => string;
    acknowledgePendingReplies?: (idsJson: string) => boolean;
};

function bridge(): ReplyBridge | null {
    if (typeof window === "undefined") return null;
    const candidate = (window as unknown as { AndroidShell?: ReplyBridge }).AndroidShell;
    return candidate && typeof candidate === "object" ? candidate : null;
}

/** 壳是否支持通知栏直接回复（老 APK 没有）。 */
export function hasNotificationReplyBridge(): boolean {
    const api = bridge();
    return typeof api?.consumePendingReplies === "function" || (typeof api?.peekPendingReplies === "function" && typeof api?.acknowledgePendingReplies === "function");
}

/** 原生队列里的一条待发回复。 */
export type PendingNotificationReply = {
    id: string;
    sessionId: string;
    text: string;
    /** 用户按下发送的时刻（原生记的墙钟），仅用于排查 */
    at: number;
};

/** 新壳先读取后确认，旧壳兼容读走并清空。 */
export function readPendingReplies(): PendingNotificationReply[] {
    try {
        const api = bridge();
        const raw = typeof api?.peekPendingReplies === "function" && typeof api?.acknowledgePendingReplies === "function" ? api.peekPendingReplies() : api?.consumePendingReplies?.();
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item): item is PendingNotificationReply => (
            !!item
            && typeof item === "object"
            && typeof (item as PendingNotificationReply).id === "string"
            && typeof (item as PendingNotificationReply).sessionId === "string"
            && typeof (item as PendingNotificationReply).text === "string"
            && (item as PendingNotificationReply).text.trim().length > 0
        ));
    } catch {
        return [];
    }
}

/**
 * 把待发队列里的回复逐条写进聊天并触发角色回应。
 *
 * 会话已被删除时跳过——一条无归属的回复写不进去，也不该硬造一个会话。
 * 返回实际发出的条数。
 */
let flushing: Promise<number> | null = null;
export function flushPendingNotificationReplies(): Promise<number> {
    if (flushing) return flushing;
    flushing = flushPendingNotificationRepliesInternal().finally(() => { flushing = null; });
    return flushing;
}
async function flushPendingNotificationRepliesInternal(): Promise<number> {
    const api = bridge();
    const pending = readPendingReplies();
    const sessions = new Set(loadChatSessions().map(s => s.id));
    const completed: string[] = [];
    const touched = new Set<string>();
    let sent = 0;
    for (const item of pending) {
        if (!sessions.has(item.sessionId)) { completed.push(item.id); continue; }
        try {
            const result = await persistNativeChatMessage({
                id: "notification-reply-chat-" + item.id,
                sessionId: item.sessionId, role: "user", content: item.text.trim(), status: "sent",
                createdAt: new Date(Number.isFinite(item.at) && item.at > 0 ? item.at : Date.now()).toISOString(),
            });
            const messages = loadChatMessages(item.sessionId);
            const index = messages.findIndex(m => m.id === result.message.id);
            const answered = messages.slice(index + 1).some(m => m.role === "assistant" && m.status !== "failed" && !m.isRetracted);
            if (!answered) touched.add(item.sessionId);
            completed.push(item.id);
            if (result.inserted) sent++;
        } catch (error) {
            console.warn("[NotificationReply] 保留未持久化的回复待重试", error);
        }
    }
    if (completed.length && api?.peekPendingReplies && api.acknowledgePendingReplies) {
        try { api.acknowledgePendingReplies(JSON.stringify(completed)); }
        catch (error) { console.warn("[NotificationReply] 确认失败，下次按消息 ID 去重", error); }
    }
    for (const sessionId of touched) {
        void requestBackgroundChatReply(sessionId).catch(error => console.warn("[NotificationReply] 回复生成失败", error));
    }
    return sent;
}

/**
 * 启动通知回复的处理：页面挂载时补发一次，之后每次收到 userReply 事件再拉一次。
 *
 * 返回取消函数（组件卸载时用）。重复调用无害——壳侧队列是「读到即清空」，
 * 拉两次不会把同一句话发两遍。
 */
export function startNotificationReplyBridge(): () => void {
    if (typeof window === "undefined") return () => { /* noop */ };
    if (!hasNotificationReplyBridge()) return () => { /* noop */ };

    // 挂载时补发：页面被系统回收期间，用户从通知里回的话都还堆在原生队列里
    void flushPendingNotificationReplies().catch(() => undefined);

    ensureShellOverlayListener();
    return subscribeShellOverlayEvents((event) => {
        if (event.action !== "userReply") return;
        void flushPendingNotificationReplies().catch(() => undefined);
    });
}
