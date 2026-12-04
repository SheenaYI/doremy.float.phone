import { lifeDue, lifeMedicineTaken, type LifeData } from './living-store';

export function livingRemindersDue(data: LifeData, day: string, time: string, predictedStart?: string | null) {
  const enabled = data.settings.reminderKinds ?? ['task', 'medicine', 'anniversary'];
  const defaultTime = data.settings.reminderTime ?? '00:00';
  const reminders: {key:string;title:string;view:string;recordId?:string}[] = data.items.flatMap(item => {
    if (item.kind !== 'task' && item.kind !== 'medicine' && item.kind !== 'anniversary') return [];
    if (!enabled.includes(item.kind) || !lifeDue(item, day) || (item.kind === 'medicine' && lifeMedicineTaken(data, item, day)) || item.checks.includes(day) || item.status === 'done' || time < (item.remindAt || defaultTime)) return [];
    const title = item.kind === 'medicine' ? '有一项用药待确认' :
      data.settings.privateKeepsakes && item.kind === 'anniversary' ? '今天有一个纪念日' : item.title;
    return [{ key: item.id + day, title, view: item.kind, recordId: item.id }];
  });
  if (enabled.includes('period') && predictedStart === day && time >= defaultTime) {
    reminders.push({ key: 'period:' + day, title: '有一项健康提醒', view:'health', recordId:undefined });
  }
  return reminders;
}

export function isLivingQuiet(settings:LifeData['settings'],time:string) {
  if(!settings.quietHoursEnabled || !settings.quietFrom || !settings.quietTo || settings.quietFrom===settings.quietTo)return false;
  return settings.quietFrom<settings.quietTo ? time>=settings.quietFrom&&time<settings.quietTo : time>=settings.quietFrom||time<settings.quietTo;
}
