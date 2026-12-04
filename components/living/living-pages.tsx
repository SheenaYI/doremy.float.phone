'use client';
import { CalendarHeart, Gift, Sparkles, ListChecks, Target, HeartPulse, Play, Wallet, SlidersHorizontal, NotebookPen } from 'lucide-react';
import { Metric, SegmentedProgress } from '@/components/data-viz/charts';
import { lifeBalance, livingAnniversaries, type LifeData } from '@/lib/living-store';
import { livingTasksOn, livingTaskDone } from '@/lib/living-insights';
import styles from './living-pages.module.css';

const pages = {
  anniversary: ['纪念日', CalendarHeart], gift: ['礼物馆', Gift], wish: ['共同心愿', Sparkles],
  task: ['今日事项', ListChecks], goal: ['目标计划', Target], health: ['健康提醒', HeartPulse],
  medicine: ['用药计划', HeartPulse], together: ['共度此刻', Play], history: ['陪伴回顾', Play],
  account: ['共同账户', Wallet], settings: ['生活设置', SlidersHorizontal], space: ['生活空间', NotebookPen],
} as const;

export function LivingPageHeading({ view, data, date, locked }: { view: string; data: LifeData; date: string; locked?: boolean }) {
  const entry = pages[view as keyof typeof pages];
  if (!entry) return null;
  const [title, Icon] = entry;
  const next = view === 'anniversary' && !locked ? livingAnniversaries(data)[0] : undefined;
  const tasks = view === 'task' ? livingTasksOn(data, date) : [];
  const completed = tasks.filter(task => livingTaskDone(task, date)).length;
  const count = (kind: string) => data.items.filter(item => item.kind === kind && !['archived', 'rejected'].includes(item.status)).length;
  return <section className={styles.heading} data-kind={view}>
    <div><Icon size={20} strokeWidth={1.6}/><h2>{title}</h2></div>
    {!locked && <>
      {view === 'anniversary' && (next ? <><Metric value={next.days === 0 ? '今天' : next.days} unit={next.days ? '天后' : undefined} label={next.item.title}/><SegmentedProgress value={next.progress} label="下一纪念日进度"/><time>{next.date}</time></> : <p>添加一个想记住的日子</p>)}
      {view === 'gift' && <Metric value={count('gift')} unit="份收藏"/>}
      {['wish', 'account'].includes(view) && <Metric value={lifeBalance(data).toLocaleString()} unit="时光币" label="共同余额"/>}
      {view === 'task' && <><Metric value={completed} unit={`/ ${tasks.length} 项已完成`}/><SegmentedProgress value={tasks.length ? completed / tasks.length * 100 : 0} label="事项完成度"/></>}
      {view === 'goal' && <Metric value={data.items.filter(item => item.kind === 'goal' && item.status === 'open').length} unit="个进行中的目标"/>}
    </>}
  </section>;
}
