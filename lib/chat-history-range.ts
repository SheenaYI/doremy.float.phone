/** Inclusive rolling time range. Unknown/future timestamps are never selected. */
export type ChatHistoryRange = 7 | 30 | 'all';
export function isInChatHistoryRange(createdAt: string, range: ChatHistoryRange, now: number): boolean {
    if (range === 'all') return true;
    const at = Date.parse(createdAt);
    return Number.isFinite(at) && Number.isFinite(now) && at >= now - range * 86400000 && at <= now;
}
