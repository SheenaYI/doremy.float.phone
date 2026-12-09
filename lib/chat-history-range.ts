/** Delete records older than the rolling retention period. Keep unknown dates unless deleting all. */
export type ChatHistoryRetention = 7 | 30 | 'all';
export function shouldDeleteChatHistory(createdAt: string, range: ChatHistoryRetention, now: number): boolean {
    if (range === 'all') return true;
    const at = Date.parse(createdAt);
    return Number.isFinite(at) && Number.isFinite(now) && at < now - range * 86400000;
}
