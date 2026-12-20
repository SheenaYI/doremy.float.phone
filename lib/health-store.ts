import { formatIsoDate, getWeekStartIso } from './calendar-utils';
import { changeLiving, healthAgreementProgress, lifeDue, lifeId, loadLiving, today, type LifeData, type LifeItem } from './living-store';
import { getMenstrualSummary, loadMenstrualConfig, loadMenstrualRecords } from './menstrual-storage';
import { hasHealthPermission, readSleep } from './perception/bridge';
import type { MiHealthSnapshot } from './mi-health';
import type { HealthData, HealthRecord, TrainingPlan, TrainingLog, ActiveTraining, HealthPermission } from './health-types';

export const healthLabels: Record<HealthPermission, string> = {
  sleep: '睡眠', activity: '运动', period: '生理周期', food: '饮食', medicine: '用药', feeling: '身体感受', training: '训练',
};
export const healthData = (life = loadLiving()): HealthData => life.health ?? {
  records: [], plans: [], logs: [], threads: {}, readAt: {}, observations: {},
  settings: { characterId: '', grants: {}, regularChat: {}, theme: 'auto', palette: 'guava', hidden: [], goals: {}, supervision: 'balanced', paused: false, reminders: false, reminderDays: 2, voice: false },
};

export function changeHealth(update: (data: HealthData, life: LifeData) => void) {
  return changeLiving(life => {
    const health = life.health ??= healthData(life);
    update(health, life);
  });
}

export function dayOffset(date: string, delta: number) {
  const day = new Date(date + 'T12:00:00');
  day.setDate(day.getDate() + delta);
  return formatIsoDate(day);
}
export const precedingDays = (date: string, count: number) => Array.from({ length: count }, (_, i) => dayOffset(date, i + 1 - count));
export function weekDates(date = today()) {
  const monday = getWeekStartIso(new Date(date + 'T12:00:00'));
  return Array.from({ length: 7 }, (_, i) => dayOffset(monday, i));
}
export function validDay(date: string, latest?: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && dayOffset(date, 0) === date && (!latest || date <= latest);
}
export function sleepMinutes(date: string, start: string, end: string) {
  if (![start, end].every(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) || start === end) throw Error('请填写不同的入睡和起床时间');
  const startDate = start > end ? dayOffset(date, -1) : date;
  return Math.round((new Date(date + 'T' + end).getTime() - new Date(startDate + 'T' + start).getTime()) / 60000);
}
export function formatMinutes(minutes: number) {
  const count = Math.round(minutes);
  return count >= 60 ? `${Math.floor(count / 60)}h ${String(count % 60).padStart(2, '0')}m` : `${count} min`;
}
export function healthNumber(raw: FormDataEntryValue | string | null, min: number, max: number, required = false, integer = true) {
  if (raw === null || String(raw).trim() === '') {
    if (required) throw Error('请填写必填数字');
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw Error(`请输入 ${min} 至 ${max} 之间的${integer ? '整数' : '数值'}`);
  return value;
}
export function activityTotals(data: HealthData, date: string) {
  const records = data.records.filter((r): r is Extract<HealthRecord, { kind: 'activity' }> => r.kind === 'activity' && r.date === date);
  const training = data.logs.filter(r => r.date === date);
  const sum = (key: 'minutes' | 'steps' | 'calories') => records.some(r => r[key] !== undefined)
    ? records.reduce((total, r) => total + (r[key] ?? 0), 0) : undefined;
  return { minutes: sum('minutes') ?? (training.length ? training.reduce((total, log) => total + log.minutes, 0) : undefined), steps: sum('steps'), calories: sum('calories') };
}
export function sleepOn(data: HealthData, date: string, device?: ReturnType<typeof readSleep>) {
  const manual = data.records.filter(r => r.kind === 'sleep' && r.date === date).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (manual?.kind === 'sleep') return { ...manual, source: '手动记录' };
  if (!device || formatIsoDate(new Date(device.endAt)) !== date) return undefined;
  const time = (n: number) => n ? new Date(n).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  return { date, minutes: device.minutes, start: time(device.startAt), end: time(device.endAt), feeling: '', updatedAt: new Date(device.endAt).toISOString(), source: 'Health Connect' };
}
/** Owner-only view. Xiaomi fills missing step values without adding overlapping sources. */
export function ownerActivityTotals(data: HealthData, date: string, xiaomi?: MiHealthSnapshot) {
  const totals = activityTotals(data, date);
  const steps = xiaomi?.date === date ? xiaomi.steps : null;
  return totals.steps === undefined && steps != null
    ? { ...totals, steps, stepsSource: '小米运动健康' }
    : { ...totals, stepsSource: totals.steps === undefined ? undefined : '手动记录' };
}

/** Manual records win; a selected Xiaomi sleep replaces Health Connect for that night only. */
export function ownerSleepOn(data: HealthData, date: string, device?: ReturnType<typeof readSleep>, xiaomi?: MiHealthSnapshot) {
  const existing = sleepOn(data, date, device);
  const sleep = xiaomi?.sleep;
  if (existing?.source === '手动记录' || !sleep || sleep.date !== date) return existing;
  return {
    date, minutes: sleep.minutes ?? undefined, start: sleep.start.slice(11, 16), end: sleep.end.slice(11, 16),
    feeling: '', updatedAt: new Date(sleep.end).toISOString(), source: '小米运动健康',
  };
}

export function periodStatus(date: string) {
  const config = loadMenstrualConfig();
  const summary = getMenstrualSummary(loadMenstrualRecords(), config, date);
  const start = summary.currentPeriodStartDate ?? summary.latest?.startDate;
  const days = start && start <= date ? Math.round((Date.parse(date) - Date.parse(start)) / 86400000) + 1 : undefined;
  return { ...summary, days, length: config.cycleLength };
}
export function medicinesDue(life: LifeData, data: HealthData, date: string) {
  return life.items.filter(item => item.kind === 'medicine' && lifeDue(item, date) && item.status !== 'done' && !item.checks.includes(date)
    && !data.records.some(r => r.kind === 'medicine' && r.itemId === item.id && r.date === date));
}
export function saveHealthRecord(record: HealthRecord) {
  if (!validDay(record.date, today())) throw Error('记录日期不能晚于今天');
  changeHealth(health => {
    if (record.kind === 'sleep' && health.records.some(r => r.id !== record.id && r.kind === 'sleep' && r.date === record.date)) throw Error('这天已有手动睡眠记录，请在详情中编辑原记录');
    health.records = [...health.records.filter(r => r.id !== record.id), record];
  });
}
export function healthCalendarEntries(data: HealthData, date: string) {
  return [
    ...data.records.filter(r => r.date === date).map(r => ({ id: r.id, title: healthLabels[r.kind] + '记录' })),
    ...data.logs.filter(r => r.date === date).map(r => ({ id: r.id, title: '训练记录' })),
  ];
}

export function validatePlan(value: unknown): TrainingPlan {
  if (!value || typeof value !== 'object') throw Error('没有收到可用的计划');
  const { title, date, exercises } = value as Partial<TrainingPlan>;
  if (typeof title !== 'string' || !title.trim() || title.length > 80 || typeof date !== 'string' || !validDay(date)
    || !Array.isArray(exercises) || !exercises.length || exercises.length > 20) throw Error('请填写计划名称、日期和 1–20 个动作');
  const cleaned = exercises.map(exercise => {
    if (!exercise || typeof exercise.name !== 'string' || !exercise.name.trim() || exercise.name.length > 60
      || !Number.isInteger(exercise.sets) || exercise.sets < 1 || exercise.sets > 30
      || typeof exercise.reps !== 'string' || !/^[1-9]\d{0,2}(?:[–—-][1-9]\d{0,2})?$/.test(exercise.reps.trim())) throw Error('每个动作需要名称、1–30 组，以及次数或次数范围');
    const reps = exercise.reps.trim().replace(/[—-]/g, '–');
    const [low, high = low] = reps.split('–').map(Number);
    if (high < low) throw Error('次数范围的上限应大于或等于下限');
    return { name: exercise.name.trim(), sets: exercise.sets, reps };
  });
  return { title: title.trim(), date, exercises: cleaned };
}
export function savePlan(value: TrainingPlan, previousDate?: string) {
  const plan = validatePlan(value);
  changeHealth(data => { data.plans = [...data.plans.filter(item => item.date !== plan.date && item.date !== previousDate), plan]; });
}
export function startTraining(plan?: TrainingPlan, now = Date.now()) {
  return changeHealth(data => {
    if (data.session) throw Error('已有一场训练，先继续或结束它');
    const exercises = plan?.exercises.map(exercise => ({ name: exercise.name, target: exercise.reps,
      sets: Array.from({ length: exercise.sets }, () => ({ reps: Number(exercise.reps.split('–')[0]), done: false })) }))
      ?? [{ name: '', target: undefined, sets: [{ reps: undefined, done: false }] }];
    data.session = { id: lifeId(), title: plan?.title ?? '自由训练', date: today(), exercises, index: 0, start: now, lastResume: now, elapsed: 0, status: 'active' };
  });
}
export const trainingElapsed = (session: ActiveTraining, now: number) => session.elapsed + (session.status === 'active' ? Math.max(0, now - session.lastResume) : 0);
export function updateTraining(id: string, update: (session: ActiveTraining) => void) {
  return changeHealth(data => { if (data.session?.id !== id) throw Error('这场训练已结束'); update(data.session); });
}
export function pauseTraining(id: string, now = Date.now()) {
  return updateTraining(id, session => {
    if (session.status === 'active') {
      session.elapsed = trainingElapsed(session, now);
      session.restRemaining = session.restUntil ? Math.max(0, session.restUntil - now) : undefined;
      session.restUntil = undefined;
      session.status = 'paused';
    } else {
      session.status = 'active';
      session.lastResume = now;
      session.restUntil = session.restRemaining ? now + session.restRemaining : undefined;
      session.restRemaining = undefined;
    }
  });
}
export function finishTraining(id: string, now = Date.now()) {
  return changeHealth(data => {
    const session = data.session;
    if (!session || session.id !== id) return;
    if (!data.logs.some(log => log.id === id)) data.logs.push({
      id, title: session.title, date: session.date, updatedAt: new Date(now).toISOString(), note: '',
      minutes: Math.round(trainingElapsed(session, now) / 60000), source: 'session',
      exercises: session.exercises.filter(exercise => exercise.name.trim() || exercise.sets.some(set => set.done))
        .map(exercise => ({ ...exercise, name: exercise.name.trim() || '未命名动作' })),
    });
    data.session = undefined;
    data.resultId = id;
  });
}
export const completedSets = (log: TrainingLog) => log.exercises.reduce((count, exercise) => count + exercise.sets.filter(set => set.done).length, 0);
export const isCompletedTraining = (log: TrainingLog) => completedSets(log) > 0;

export const agreementTypes = { training: '本周完成训练', sleep: '本周记录睡眠', food: '本周记录饮食' } as const;
export type AgreementKind = keyof typeof agreementTypes;
export const healthAgreements = (life: LifeData, characterId: string) => life.items.filter(item =>
  item.kind === 'goal' && item.characterId === characterId && item.link?.startsWith('health-agreement:') && item.status === 'open');
export function agreementProgress(data: HealthData, item: LifeItem, dates = weekDates()) {
  return healthAgreementProgress({ health: data }, item, dates);
}

export function healthSnapshot(data: HealthData, characterId: string, date = today()) {
  const grants = data.settings.grants[characterId] ?? [];
  const rows: { kind: HealthPermission; value: string; at?: string }[] = [];
  for (const kind of grants) {
    const records = data.records.filter(record => record.kind === kind && record.date === date);
    const at = records.map(record => record.updatedAt).sort().at(-1);
    if (kind === 'sleep') {
      const sleep = sleepOn(data, date, hasHealthPermission() ? readSleep() : null);
      if (sleep) rows.push({ kind, value: `${formatMinutes(sleep.minutes)} · ${sleep.source}${sleep.feeling ? ' · ' + sleep.feeling : ''}`, at: sleep.updatedAt });
    }
    if (kind === 'activity') {
      const totals = activityTotals(data, date);
      const values = [totals.steps !== undefined && `${totals.steps} 步`, records.length && `${totals.minutes} 分钟`, totals.calories !== undefined && `${totals.calories} kcal`].filter(Boolean);
      if (values.length) rows.push({ kind, value: values.join(' · '), at });
    }
    if (kind === 'period') {
      const period = periodStatus(date);
      if (period.days) rows.push({ kind, value: `自最近记录开始第 ${period.days} 天${period.todayState?.type === 'period' ? ' · 实际经期' : ''}`, at: period.latest?.updatedAt });
    }
    if (kind === 'food' && records.length) {
      const totals = (['calories', 'protein', 'carbs', 'fat'] as const).flatMap((key, index) => {
        const values = records.flatMap(record => record.kind === 'food' && record[key] !== undefined ? [record[key]!] : []);
        return values.length ? [`${['热量', '蛋白质', '碳水', '脂肪'][index]} ${values.reduce((sum, n) => sum + n, 0).toLocaleString('zh-CN', { maximumFractionDigits: 1 })}${key === 'calories' ? ' kcal' : 'g'}${values.length < records.length ? '（部分已填）' : ''}`] : [];
      });
      rows.push({ kind, value: [`已记录 ${records.length} 餐`, ...totals].join(' · '), at });
    }
    if (kind === 'medicine' && records.length) rows.push({ kind, value: `已确认 ${records.length} 次服用`, at });
    if (kind === 'feeling' && records.length) rows.push({ kind, value: records.flatMap(r => r.kind === 'feeling' ? r.tags : []).slice(-6).join('、') || '有身体感受记录', at });
    if (kind === 'training') {
      const plan = data.plans.find(p => p.date === date);
      const logs = data.logs.filter(log => log.date === date);
      const session = data.session?.date === date ? data.session : undefined;
      const live = session?.exercises[session.index];
      const actual = live?.name ? `正在练习${live.name}，已完成 ${live.sets.filter(set => set.done).length} 组` : '';
      if (plan || logs.length || actual) rows.push({ kind, value: [plan?.title, logs.length > 0 && `已记录 ${logs.length} 场训练`, actual].filter(Boolean).join(' · '), at: logs.map(log => log.updatedAt).sort().at(-1) });
    }
  }
  return rows;
}

export function regularChatHealthContext(characterId: string) {
  try {
    const data = healthData();
    if (!data.settings.regularChat[characterId]) return '';
    return healthSnapshot(data, characterId).map(row => `${healthLabels[row.kind]}：${row.value}`).join('；');
  } catch { return ''; }
}

/** Explicit tool calls use the same per-character sharing controls as ordinary chat. */
export function readChatActivity(characterId: string) {
  const data = healthData();
  const grants = data.settings.grants[characterId] ?? [];
  if (!data.settings.regularChat[characterId] || !grants.some(kind => kind === 'activity' || kind === 'training')) return null;
  return healthSnapshot(data, characterId)
    .filter(row => row.kind === 'activity' || row.kind === 'training')
    .map(row => `${healthLabels[row.kind]}：${row.value}`).join('；');
}
