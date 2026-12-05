import type { HealthData } from './health-types';
import type { LivingLink } from './living-links';
import { LIVING_MODULES, type LivingRecordKind } from './living-modules';
import { kvGet, kvSet, registerKvMigration, isKvHydrated } from './kv-db';
import { formatIsoDate, getWeekDates, getWeekStartIso } from './calendar-utils';
export const LIVING_KEY = 'ai_phone_living_v1', LIVING_EVENT = 'float-living-updated';
registerKvMigration(LIVING_KEY);
export type LifeKind = LivingRecordKind;
export type LifeItem = {
    id: string;
    kind: LifeKind;
    title: string;
    note: string;
    date: string;
    cover?: string;
    featured?: boolean;
    condition?: 'points' | 'task' | 'date' | 'none';
    conditionTaskId?: string;
    characterId?: string;
    owner?: 'user' | 'character' | 'both';
    status: 'open' | 'done' | 'pending' | 'rejected' | 'archived';
    points: number;
    parentId?: string;
    priority?: 'low' | 'normal' | 'high';
    repeat?: 'none' | 'daily' | 'weekly' | 'yearly';
    checks: string[];
    tags?: string;
    review?: string;
    from?: string;
    to?: string;
    giftType?: 'real'|'virtual'|'world';
    link?: string;
    reference?: LivingLink;
    remindAt?: string;
    createdAt: string;
};
export type LifeMessage = {
    id: string;
    role: 'user' | 'assistant';
    text: string;
    image?: string;
    audio?: string;
    voiceOnPlay?: boolean;
    at: string;
    syncId?: string;
    favorite?: boolean;
    kind?: 'keepsake';
};
export type LifeSession = {
    id: string;
    characterId: string;
    theme: string;
    userTask: string;
    roleTask: string;
    scene?: string;
    sprite?: string;
    status: 'active' | 'paused' | 'ended';
    start: number;
    lastResume: number;
    elapsed: number;
    end?: number;
    pausedAt?: number;
    until?: number;
    interval: number;
    mode: 'silent' | 'interactive';
    voice: boolean;
    voiceEvery?: number;
    replyImages?: boolean;
    imageEvery?: number;
    backgroundMessages?: boolean;
    sync: 'full' | 'summary' | 'none';
    messages: LifeMessage[];
    intervals?: {
        start: number;
        end: number;
    }[];
    summary?: string;
    error?: string;
    nextAt: number;
    rate: number;
    settled: boolean;
};
export type LifeLedger = {
    id: string;
    amount: number;
    reason: string;
    at: string;
};
export type LivingDisplay = {
    style: 'ecg' | 'ticket' | 'time' | 'rings';
    mode: 'countup' | 'countdown';
    anniversaryIds: string[];
    accent: string;
    background?: string;
    userAvatar?: string;
    roleAvatar?: string;
    companionStyle: 'cover' | 'data';
};
export const LIVING_DISPLAY_DEFAULTS: LivingDisplay = { style: 'ecg', mode: 'countup', anniversaryIds: [], accent: '#47786c', companionStyle: 'data' };
export const LIFE_CARDS = LIVING_MODULES.map(m=>m.id);
export type LifeCard = typeof LIFE_CARDS[number];
export type LifeData = {
    version: 1;
    health?: HealthData;
    items: LifeItem[];
    sessions: LifeSession[];
    ledger: LifeLedger[];
    noticeKeys?: string[];
    snoozedNotices?: Record<string, number>;
    settings: {
        theme: 'light' | 'dark' | 'auto';
        characterId: string;
        since: string;
        rate: number;
        focusRate: number;
        sync: LifeSession['sync'];
        interval: number;
        healthAI: boolean;
        reminders: boolean;
        inAppReminders?: boolean;
        quietHoursEnabled?: boolean;
        quietFrom?: string;
        quietTo?: string;
        privateNotificationPreview?: boolean;
        reducedCeremony?: boolean;
        reminderTime?: string;
        reminderKinds?: Array<'task' | 'medicine' | 'anniversary' | 'period'>;
        hiddenCalendarKinds?: string[];
        calendarColors?: Record<string, string>;
        privateKeepsakes?: boolean;
        display?: LivingDisplay;
        voiceEvery?: number;
        backgroundMessages?: boolean;
        nativeWidgets?: string[];
        cards: {
            id: LifeCard;
            hidden: boolean;
            size: 'small' | 'medium' | 'large';
            cover?: string;
        }[];
    };
};
const initial = (): LifeData => ({ version: 1, items: [], sessions: [], ledger: [], settings: { theme: 'light', characterId: '', since: '', rate: 1, focusRate: 1, sync: 'summary', interval: 10, healthAI: false, reminders: false, display: {...LIVING_DISPLAY_DEFAULTS}, voiceEvery: 1, backgroundMessages: false, cards: LIFE_CARDS.map(id => ({ id, hidden: id === 'footprint', size: LIVING_MODULES.find(m=>m.id===id)!.size })) } });
export function loadLiving(): LifeData { const raw = kvGet(LIVING_KEY); if (!raw)
    return initial(); try {
    const d = JSON.parse(raw);
    if (d.version !== 1 || !Array.isArray(d.items) || !Array.isArray(d.sessions) || !Array.isArray(d.ledger))
        throw Error();
    if(d.ledger.some((t:LifeLedger)=>!t||typeof t.id!=='string'||!Number.isSafeInteger(t.amount))||d.items.some((i:LifeItem)=>!i||typeof i.id!=='string'||!Array.isArray(i.checks))||d.sessions.some((s:LifeSession)=>!s||typeof s.id!=='string'||!Array.isArray(s.messages)))throw Error();
    const base = initial();
    const settings={...base.settings,...d.settings};
    for(const key of ['rate','focusRate'] as const)settings[key]=Number.isFinite(settings[key])?Math.max(0,Math.min(100,settings[key])):base.settings[key];
    const cards = Array.isArray(d.settings?.cards) ? d.settings.cards : base.settings.cards;
    // Add optional cards without altering the user's existing order, covers or visibility.
    for (const card of base.settings.cards) if (!cards.some((c: LifeData['settings']['cards'][number]) => c.id === card.id)) cards.push(card);
    return { ...d, settings: { ...settings, display: { ...LIVING_DISPLAY_DEFAULTS, ...d.settings?.display }, cards } };
}
catch {
    throw new Error('生活数据无法读取，已保留原始数据；请先备份后恢复。');
} }
export function changeLiving(fn: (d: LifeData) => void) { if (!isKvHydrated())
    throw new Error('本地数据仍在加载，请稍后再试'); const d = loadLiving(); fn(d); kvSet(LIVING_KEY, JSON.stringify(d)); window.dispatchEvent(new Event(LIVING_EVENT)); return d; }
export const lifeId = () => crypto.randomUUID();
export const today = () => formatIsoDate(new Date());
export function addLifeItem(value: Omit<LifeItem, 'id' | 'createdAt' | 'checks'>) { const item = { ...value, id: lifeId(), createdAt: new Date().toISOString(), checks: [] }; changeLiving(d => d.items.push(item)); return item; }
export function elapsedLife(s: LifeSession, now = Date.now()) { return Math.max(0, s.elapsed + (s.status === 'active' ? Math.max(0, Math.min(now, s.until || now) - s.lastResume) : 0)); }
export const lifeBalance = (d: LifeData) => d.ledger.reduce((n, t) => n + t.amount, 0);
export function settleLife(id: string, now = Date.now()) { return changeLiving(d => { const s = d.sessions.find(s => s.id === id); if (!s)
    throw Error('陪伴记录不存在'); if (s.settled)
    return; if (s.status === 'active')
    (s.intervals || (s.intervals = [])).push({ start: s.lastResume, end: Math.min(now, s.until || now) }); s.elapsed = elapsedLife(s, now); s.status = 'ended'; s.end = Math.min(now, s.until || now); s.settled = true; const points = Math.floor(s.elapsed / 60000 * s.rate); if (!d.ledger.some(t => t.id === `session:${id}`))
    d.ledger.push({ id: `session:${id}`, amount: points, reason: `共度 · ${s.theme}`, at: new Date(now).toISOString() }); }); }
export function redeemLife(id: string) { return changeLiving(d => { const w = d.items.find(i => i.id === id && i.kind === 'wish'); if (!w || w.status !== 'open')
    throw Error('请先接受这个心愿，或它已经兑现'); const points = !w.condition || w.condition === 'points' ? w.points : 0;
    if (w.condition === 'date' && w.date > today()) throw Error('还没有到约定的日期');
    if (w.condition === 'task' && !d.items.some(item=>item.id===w.conditionTaskId && item.kind==='task' && item.status==='done')) throw Error('请先完成关联事项');
    if (!Number.isSafeInteger(points) || points < 0)
    throw Error('积分无效'); if (lifeBalance(d) < points)
    throw Error('时光币还不足，继续慢慢积累吧'); if (d.ledger.some(t => t.id === `wish:${id}`))
    return; d.ledger.push({ id: `wish:${id}`, amount: -points, reason: `兑现 · ${w.title}`, at: new Date().toISOString() }); w.status = 'done'; w.checks.push(today()); }); }
export function toggleLifeTask(id: string, date = today()) { changeLiving(d => { const i = d.items.find(x => x.id === id); if (!i)
    return; if (i.checks.includes(date)) {
    i.checks = i.checks.filter(x => x !== date);
    i.status = 'open';
}
else {
    i.checks.push(date);
    if (!i.repeat || i.repeat === 'none')
        i.status = 'done';
} }); }
export function lifeDue(i: LifeItem, date: string) { if (i.status === 'rejected' || i.status === 'archived')
    return false; if (i.kind === 'anniversary' && i.repeat === 'yearly')
    return i.date <= date && annualLifeDate(i.date, Number(date.slice(0,4))) === date; if (i.repeat === 'daily')
    return i.date <= date; if (i.repeat === 'weekly')
    return i.date <= date && new Date(i.date + 'T12:00:00').getDay() === new Date(date + 'T12:00:00').getDay(); return i.date === date; }
export function lifeMedicineTaken(data: LifeData, item: LifeItem, date: string) {
    return item.checks.includes(date) || ((!item.repeat || item.repeat === 'none') && item.status === 'done')
        || (data.health?.records.some(record => record.kind === 'medicine' && record.itemId === item.id && record.date === date) ?? false);
}
export function lifeEvents(d: LifeData, date: string) { return [...d.items.filter(i => lifeDue(i, date) || i.checks.includes(date)).map(i => ({ id: i.id, title: i.title, kind: i.kind, predicted: false, done: i.kind === 'medicine' ? lifeMedicineTaken(d, i, date) : i.checks.includes(date) || i.status === 'done' })), ...d.sessions.filter(s => s.end && formatIsoDate(new Date(s.end)) === date).map(s => ({ id: s.id, title: `共度 · ${s.theme}`, kind: 'together', predicted: false, done: true }))]; }

function lifeDayNumber(date:string){const [year,month,day]=date.split('-').map(Number);return Math.floor(Date.UTC(year,month-1,day)/86400000);}
function annualLifeDate(date:string,year:number){const [,m,d]=date.split('-').map(Number),day=Math.min(d,new Date(year,m,0).getDate());return `${year}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`;}
/** Calendar-day arithmetic keeps the countdown independent of daylight-saving time. */
export function nextLivingAnniversary(data:LifeData,now=today()){
 return livingAnniversaries(data,now)[0] || null;
}
export function livingAnniversaries(data:LifeData,now=today()){
 const candidates=data.items.filter(i=>i.kind==='anniversary'&&!['archived','rejected'].includes(i.status)&&/^\d{4}-\d{2}-\d{2}$/.test(i.date)).map(item=>{
  let date=item.date;let start=data.settings.since||item.createdAt.slice(0,10);
  if(item.repeat==='yearly'){let year=Math.max(Number(now.slice(0,4)),Number(item.date.slice(0,4)));date=annualLifeDate(item.date,year);if(date<now){year++;date=annualLifeDate(item.date,year);}const previous=annualLifeDate(item.date,year-1);if(previous>=item.date)start=previous;}
  const days=lifeDayNumber(date)-lifeDayNumber(now),span=lifeDayNumber(date)-lifeDayNumber(start);return {item,date,start,days,progress:Math.max(0,Math.min(100,span>0?Math.round((lifeDayNumber(now)-lifeDayNumber(start))/span*100):days===0?100:0))};
 }).filter(e=>e.days>=0).sort((a,b)=>a.days-b.days||a.date.localeCompare(b.date));return candidates;
}
export function livingTogetherDays(since:string,now=today()){if(!/^\d{4}-\d{2}-\d{2}$/.test(since)||since>now)return null;return Math.max(0,lifeDayNumber(now)-lifeDayNumber(since))+1;}

export function healthAgreementProgress(data: Pick<LifeData, 'health'>, item: LifeItem, dates: string[]) {
    const kind = item.link?.split(':')[1];
    if (kind === 'training') return data.health?.logs.filter(log => dates.includes(log.date) && log.exercises.some(exercise => exercise.sets.some(set => set.done))).length ?? 0;
    return new Set(data.health?.records.filter(record => record.kind === kind && dates.includes(record.date)).map(record => record.date)).size;
}
export function livingGoalProgress(d:LifeData,id:string){
 const goal = d.items.find(item => item.id === id);
 if (d.health && goal?.link?.startsWith('health-agreement:') && goal.points > 0) {
  const days = getWeekDates(getWeekStartIso(new Date()));
  return Math.min(100, Math.round(healthAgreementProgress(d, goal, days) * 100 / goal.points));
 }
 const descendants=new Set([id]);let changed=true;while(changed){changed=false;for(const i of d.items)if(i.parentId&&descendants.has(i.parentId)&&!descendants.has(i.id)){descendants.add(i.id);changed=true;}}const leaves=d.items.filter(i=>descendants.has(i.id)&&i.kind==='task'&&!d.items.some(child=>child.parentId===i.id&&child.kind==='task'));return leaves.length?Math.round(leaves.filter(i=>i.status==='done').length/leaves.length*100):d.items.find(i=>i.id===id)?.status==='done'?100:0;}
export function assertLivingParent(d:LifeData,id:string|undefined,parentId:string|undefined){const seen=new Set(id?[id]:[]);let next=parentId;while(next){if(seen.has(next))throw Error('目标或子任务不能形成循环关联');seen.add(next);next=d.items.find(i=>i.id===next)?.parentId;}}

/** Front-facing views and desktop widgets share the keepsake privacy filter. */
export function livingPublicView(data: LifeData): LifeData {
    if (!data.settings.privateKeepsakes) return data;
    return {
        ...data,
        items: data.items.filter(item => item.kind !== 'anniversary' && item.kind !== 'gift' && !item.link?.startsWith('anniversary:')),
        settings: {
            ...data.settings,
            cards: data.settings.cards.map(card => ['anniversary', 'gift'].includes(card.id) ? { ...card, cover: undefined } : card),
        },
    };
}
