import { elapsedLife, lifeDue, livingGoalProgress, type LifeData, type LifeSession, type LifeItem } from './living-store';
import { formatIsoDate } from './calendar-utils';

export function livingDateRange(last: string, count: number) {
    const date = new Date(last + 'T12:00:00');
    return Array.from({ length: count }, (_, i) => { const d = new Date(date); d.setDate(d.getDate() - count + 1 + i); return formatIsoDate(d); });
}
export function livingTasksOn(data: LifeData, date: string) {
    return data.items.filter(i => i.kind === 'task' && i.status !== 'archived' && i.status !== 'rejected' && (lifeDue(i, date) || i.checks.includes(date) || (i.date < date && i.status === 'open' && (!i.repeat || i.repeat === 'none'))));
}
export function livingTaskDone(item: LifeItem, date: string) { return item.checks.includes(date) || item.status === 'done'; }

/** Attribute effective intervals to local calendar days; paused time never enters a bar. */
export function livingSessionDays(session: LifeSession, now = Date.now()) {
    const intervals = [...(session.intervals || [])];
    if (session.status === 'active') intervals.push({ start: session.lastResume, end: Math.min(now, session.until || now) });
    // Old settled records without intervals have only an aggregate: retain that exact total on their end day.
    if (!intervals.length && session.elapsed > 0) return new Map([[formatIsoDate(new Date(session.end || session.pausedAt || session.start)), session.elapsed]]);
    const result = new Map<string, number>();
    for (const interval of intervals) {
        let start = interval.start;
        const end = Math.min(interval.end, now);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
        // Bound imported malformed intervals, rather than looping through decades.
        let guard = 0;
        while (start < end && guard++ < 370) {
            const day = formatIsoDate(new Date(start)), next = new Date(start);
            next.setHours(24, 0, 0, 0);
            const stop = Math.min(end, next.getTime());
            result.set(day, (result.get(day) || 0) + stop - start);
            start = stop;
        }
    }
    // Legacy snapshots may contain an earlier aggregate plus only the newest interval.
    const expected = elapsedLife(session, now), assigned = [...result.values()].reduce((a, b) => a + b, 0);
    if (expected > assigned) { const day = formatIsoDate(new Date(session.end || session.pausedAt || session.lastResume)); result.set(day, (result.get(day) || 0) + expected - assigned); }
    return result;
}

export function livingInsights(data: LifeData, now = Date.now()) {
    const date = formatIsoDate(new Date(now)), days = livingDateRange(date, 7), activityDays = livingDateRange(date, 56);
    const totals = new Map<string, number>(), activity = new Map<string, Set<string>>();
    const add = (day: string, id: string) => { if (!activityDays.includes(day)) return; if (!activity.has(day)) activity.set(day, new Set()); activity.get(day)!.add(id); };
    for (const s of data.sessions) for (const [day, ms] of livingSessionDays(s, now)) { totals.set(day, (totals.get(day) || 0) + ms); if (ms > 0) add(day, `session:${s.id}`); }
    for (const item of data.items) {
        const created = new Date(item.createdAt);
        if (Number.isFinite(created.getTime()) && created.getTime() <= now) add(formatIsoDate(created), `item:${item.id}`);
        for (const day of item.checks) if (day <= date) add(day, `check:${item.id}`);
    }
    const monday = new Date(now); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    const weekStart = formatIsoDate(monday);
    const weeklyMs = [...totals].filter(([d]) => d >= weekStart && d <= date).reduce((n, [, ms]) => n + ms, 0);
    const weeklyEarned = data.ledger.filter(t => t.amount > 0 && new Date(t.at).getTime() >= monday.getTime() && new Date(t.at).getTime() <= now).reduce((n, t) => n + t.amount, 0);
    const earned = days.map(day => data.ledger.filter(t => t.amount > 0 && formatIsoDate(new Date(t.at)) === day).reduce((n, t) => n + t.amount, 0));
    return {
        date, days, weeklyMs, weeklyEarned,
        companion: days.map(d => ({ label: d, value: (totals.get(d) || 0) / 60000 })),
        income: days.map((d, i) => ({ label: d, value: earned[i] })),
        activity: activityDays.map(d => ({ label: d, value: activity.get(d)?.size || 0 })),
        goals: data.items.filter(i => i.kind === 'goal' && i.status === 'open').map(i => ({ item: i, progress: livingGoalProgress(data, i.id) })),
        gifts: data.items.filter(i => i.kind === 'gift' && i.status !== 'archived').sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
}
