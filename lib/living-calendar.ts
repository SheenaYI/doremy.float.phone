import { healthCalendarEntries, healthData } from './health-store';
import { lifeEvents, type LifeData } from './living-store';
import { livingFocusRecords } from './living-focus';
import { loadCalendarWeekPlan } from './calendar-storage';
import { loadCalendarDayRecord } from './calendar-day-storage';
import { formatIsoDate, getWeekStartIso } from './calendar-utils';
export function livingCalendarEvents(data: LifeData, date: string) { const base = lifeEvents(data, date); const focus = livingFocusRecords().filter(r => r.end && formatIsoDate(new Date(r.end)) === date).map(r => ({ id: `focus:${r.id}`, title: `专注 · ${r.title}`, kind: 'focus', predicted: false, done: true })); const plan = loadCalendarWeekPlan('user', 'self', getWeekStartIso(new Date(date + 'T12:00:00'))); const scheduled = (plan?.items || []).filter(i => i.date === date).map(i => ({ id: `calendar:${i.id}`, title: `${i.startTime} ${i.title}`, kind: 'calendar', predicted: false, done: false })); const experiences = (loadCalendarDayRecord('user', 'self', date)?.experiences || []).map(i => ({ id: `experience:${i.id}`, title: i.title, kind: 'calendar', predicted: false, done: true })); const health = healthCalendarEntries(healthData(data), date).map(entry => ({ ...entry, kind: 'health', predicted: false, done: true })); return [...base, ...focus, ...scheduled, ...experiences, ...health]; }
