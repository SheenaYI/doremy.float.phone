'use client';
import { useEffect, useState } from 'react';
import { loadLiving, livingPublicView, LIVING_EVENT, lifeBalance, type LifeData } from '@/lib/living-store';
import { livingInsights, livingTasksOn, livingTaskDone } from '@/lib/living-insights';
import { CapsuleBar, Metric, MultiRing } from '@/components/data-viz/charts';
import { LivingBond } from './living-bond';
import styles from './living-widget.module.css';

export type LivingWidgetKind = 'anniversary' | 'ticket' | 'together' | 'wish' | 'task' | 'collection';
export function LivingWidget({ kind, preview = false }: { kind: LivingWidgetKind; preview?: boolean }) {
  const [data, setData] = useState<LifeData | null>(null), [now, setNow] = useState(Date.now());
  useEffect(() => { const update = () => { try { setData(livingPublicView(loadLiving())); setNow(Date.now()); } catch { setData(null); } }; update(); window.addEventListener(LIVING_EVENT, update); const timer = setInterval(update, 60000); return () => { clearInterval(timer); window.removeEventListener(LIVING_EVENT, update); }; }, []);
  if (!data) return <div className={styles.widget}>生活记录暂不可用</div>;
  const stats = livingInsights(data, now), tasks = livingTasksOn(data, stats.date), done = tasks.filter(t => livingTaskDone(t, stats.date)).length;
  const wish = data.items.find(i => i.kind === 'wish' && i.status === 'open');
  const open = () => { if (preview) return; sessionStorage.setItem('float-living-launch', ['anniversary', 'ticket'].includes(kind) ? 'anniversary' : kind === 'collection' ? 'home' : kind); window.dispatchEvent(new CustomEvent('open-app', { detail: { appId: 'living' } })); };
  return <div className={styles.widget} data-kind={kind} data-theme={data.settings.theme === 'auto' ? undefined : data.settings.theme}>
    {kind === 'anniversary' || kind === 'ticket' ? <LivingBond data={data} compact density="widget" onOpen={preview ? undefined : open} styleOverride={kind === 'ticket' ? 'ticket' : undefined}/> : <button onClick={open} disabled={preview} className={styles.summary}>
      <small>THE ART OF LIVING</small><h3>{kind === 'together' ? '共度此刻' : kind === 'wish' ? '共同心愿' : kind === 'task' ? '今日事项' : '我们的生活'}</h3>
      {kind === 'together' ? <div className={styles.pair}><Metric value={(stats.weeklyMs / 3600000).toLocaleString(undefined, { maximumFractionDigits: 1 })} unit="小时" label="本周已陪伴"/><CapsuleBar points={stats.companion.map(p => ({ label: p.label.slice(5), value: p.value }))} label="近七天陪伴分钟数" compact/></div> : kind === 'wish' ? <><Metric value={lifeBalance(data).toLocaleString()}/><small>时光币</small><p>{wish?.title || '一起期待，慢慢实现。'}</p></> : kind === 'task' ? <div className={styles.pair}><MultiRing rings={[{ label: '事项完成', value: tasks.length ? done / tasks.length * 100 : 0 }]} label="今日事项完成度"><strong>{done}/{tasks.length}</strong></MultiRing><div>{tasks.slice(0, 2).map(t => <p key={t.id}>{livingTaskDone(t, stats.date) ? '✓ ' : '○ '}{t.title}</p>)}{!tasks.length && <p>今天想完成什么？</p>}</div></div> : <div className={styles.pair}><Metric value={stats.activity.filter(p => p.value > 0).length} unit="天有记录"/><div><p>事项 {done}/{tasks.length}</p><p>共同账户 {lifeBalance(data)}</p></div></div>}
    </button>}
  </div>;
}
