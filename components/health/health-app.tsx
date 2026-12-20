'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, CirclePlay, Dumbbell, Heart, HeartPulse, MessageCircle, Plus, Settings2, Sparkles, Watch } from 'lucide-react';
import { CapsuleBar, MultiRing, SegmentedProgress } from '@/components/data-viz/charts';
import { loadCharacters } from '@/lib/character-storage';
import { resolveUserIdentity } from '@/lib/settings-storage';
import { loadVnSprites, loadVnScenes } from '@/lib/vn-asset-storage';
import { hasHealthPermission, readMiHealthState, readSleep, refreshHealth } from '@/lib/perception/bridge';
import { LIVING_EVENT, lifeId, loadLiving, today, type LifeItem } from '@/lib/living-store';
import { ownerActivityTotals, changeHealth, formatMinutes, healthAgreements, healthData, healthLabels, healthSnapshot, isCompletedTraining, medicinesDue, periodStatus, precedingDays, ownerSleepOn, startTraining, weekDates } from '@/lib/health-store';
import type { MiHealthSnapshot } from '@/lib/mi-health';
import type { HealthData, HealthKind, HealthSettings, TrainingLog, TrainingPlan } from '@/lib/health-types';
import { askCoach, cancelCoach, speakCoach } from '@/lib/health-coach';
import { AgreementSheet, CoachChat, CoachHome, HealthSettingsView, type CoachProfile } from './health-coach';
import { Avatar, healthIcons, healthTones } from './health-ui';
import { HealthDetail, PeriodDial, RecordSheet, type RecordDraft } from './health-records';
import { LogSheet, PlanSheet, TrainingHistory, TrainingHome, TrainingResult, TrainingSession } from './health-training';
import { NutritionPage } from './health-nutrition';
import { XiaomiSettings } from './health-xiaomi';
import s from './health.module.css';

type Tab = 'body' | 'training' | 'coach';
type View = 'main' | 'settings' | 'detail' | 'session' | 'history' | 'result' | 'chat';
type Dialog = { type: 'record'; draft: RecordDraft } | { type: 'plan'; initial: TrainingPlan; original?: TrainingPlan }
  | { type: 'log'; initial?: TrainingLog } | { type: 'agreement'; item?: LifeItem };
type Toast = { text: string; undo?: { label: string; run: () => void } };
const tabs = [{ id: 'body', label: '身体', icon: HeartPulse }, { id: 'training', label: '训练', icon: Dumbbell }, { id: 'coach', label: '私教', icon: MessageCircle }] as const;
const tabTitles = { body: '身体有迹.', training: '一起变强.', coach: '有他在.' };
const tabKickers = { body: 'VITALITY', training: 'PERSONAL TRAINING', coach: 'YOUR PERSONAL COACH' };
const viewTitles: Partial<Record<View, string>> = { settings: '健康设置', session: '正在训练', history: '训练历史', result: '训练小结' };
const captureMessage = (e: unknown) => e instanceof Error ? e.message : String(e);
const formatTime = (iso: string) => new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });

function BodyHome({ date, data, life, device, synced, xiaomi, coach, agree, detail, train, openCoach, observe, busy }: {
  date: string; data: HealthData; life: ReturnType<typeof loadLiving>; device: ReturnType<typeof readSleep>; synced?: number; xiaomi?: MiHealthSnapshot;
  coach?: CoachProfile; agree?: LifeItem; detail: (kind: HealthKind) => void;
  train: () => void; openCoach: () => void; observe: () => void; busy: boolean;
}) {
  const totals = ownerActivityTotals(data, date, xiaomi), sleep = ownerSleepOn(data, date, device, xiaomi), period = periodStatus(date);
  const plan = data.plans.find(item => item.date === date);
  const served = data.records.filter(record => record.date === date && record.kind === 'food').length;
  const medicines = medicinesDue(life, data, date).length;
  const observation = coach ? data.observations[coach.id] : undefined;
  const todayObservation = observation && new Date(observation.at).toDateString() === new Date().toDateString() ? observation : undefined;
  const recentSleep = precedingDays(date, 7).map(day => ({ label: day.slice(-2), value: ownerSleepOn(data, day, device, xiaomi)?.minutes ?? Number.NaN }));
  const done = data.logs.some(log => log.date === date && isCompletedTraining(log));
  const weeklyCount = data.logs.filter(log => weekDates().includes(log.date) && isCompletedTraining(log)).length;
  const metrics = [
    { key: 'steps', label: '今日步数', unit: '步', color: 'var(--chart-green)' },
    { key: 'minutes', label: '运动时间', unit: 'min', color: 'var(--chart-rose)' },
    { key: 'calories', label: '活动消耗', unit: 'kcal', color: 'var(--chart-amber)' },
  ] as const;
  const rings = metrics.flatMap(metric => {
    const goal = data.settings.goals[metric.key], amount = totals[metric.key];
    return goal ? [{ label: metric.label, value: amount === undefined ? 0 : amount / goal * 100, color: metric.color }] : [];
  });
  const visible = (kind: HealthKind | 'training') => !data.settings.hidden.includes(kind);
  const predictedDate = period.nextPredicted ? `${Number(period.nextPredicted.slice(5, 7))}月${Number(period.nextPredicted.slice(-2))}日` : undefined;
  return <>
    <section className={s.card} data-tone="rose">
      <button className={s.observation} onClick={openCoach}><Avatar asset={coach?.avatar} name={coach?.name || '私教'}/><span><b>{coach ? '他的健康手记' : '健康陪伴'}</b><small>{todayObservation ? '今日 ' + formatTime(todayObservation.at) + ' · 身体观察' : coach?.name || '选择一位已有角色'}</small></span><MessageCircle size={20}/></button>
      <p>{todayObservation?.text || '留一段时间，听听身体今天的感受。'}</p>
      {coach && !todayObservation && <button className={s.textButton} onClick={observe} disabled={busy || !healthSnapshot(data, coach.id).length}><Sparkles size={16}/>{busy ? '正在整理…' : '请他写一条观察'}</button>}
    </section>
    {visible('activity') && <button className={`${s.card} ${s.cardButton} ${s.activityCard}`} data-tone="green" onClick={() => detail('activity')}>
      <span className={s.between}><b>今日活力</b><small className={s.eyebrow}>DAILY ACTIVITY</small></span>
      <span className={s.activityContent}>
        <span className={s.activityChart}>
          {rings.length ? <MultiRing label="活动目标进度" rings={rings}><Heart size={23} fill="currentColor"/></MultiRing>
            : <span className={s.trackEmblem}><i/><i/><i/><Heart size={31} fill="currentColor" aria-hidden="true"/></span>}
        </span>
        <span className={s.metrics}>{metrics.map(metric => <span className={s.metric} key={metric.key}><small><i style={{ background: metric.color }}/>{metric.label}</small><span><strong>{totals[metric.key]?.toLocaleString('zh-CN') ?? '—'}</strong> <small>{metric.unit}</small></span></span>)}</span>
      </span>
      <span className={`${s.between} ${s.sourceLine}`}><span className={s.iconText}><Watch size={16}/>{totals.stepsSource || (totals.minutes !== undefined ? '手动运动 · 训练日志' : '暂无活动数据 · 可手动记录')}</span><ChevronRight size={16}/></span>
    </button>}
    {(visible('sleep') || visible('period')) && <div className={s.tiles}>
      {visible('sleep') && <button className={`${s.card} ${s.cardButton} ${s.sleepTile}`} data-tone="sleep" onClick={() => detail('sleep')}>
        <span className={s.iconText}><healthIcons.sleep size={18}/>昨夜睡眠</span><strong>{sleep?.minutes !== undefined ? formatMinutes(sleep.minutes) : '—'}</strong>
        <CapsuleBar compact label="近七日睡眠" points={recentSleep} formatValue={n => Number.isFinite(n) ? formatMinutes(n) : '无记录'}/>
        <small>{sleep?.source === 'Health Connect' && synced ? '设备同步 ' + formatTime(new Date(synced).toISOString()) : sleep?.source || '近七日睡眠'}</small>
      </button>}
      {visible('period') && <button className={`${s.card} ${s.cardButton}`} data-tone="rose" onClick={() => detail('period')}>
        <span className={s.iconText}><healthIcons.period size={18}/>生理周期</span>
        <span className={s.periodTile}><PeriodDial days={period.days} cycle={period.length}/><span><small>预计下次</small><strong>{predictedDate || '—'}</strong></span></span>
        <small>{period.todayState?.type === 'period' ? '实际经期' : predictedDate ? '周期预测' : '尚未记录'}</small>
      </button>}
    </div>}
    {visible('training') && <section className={s.card}>
      <div className={s.between}><h2 className={s.iconText}><Dumbbell size={18}/>今日训练</h2><small>{data.session ? '训练进行中' : done ? '已有完成记录' : plan ? '待训练' : '自由安排'}</small></div>
      <div className={s.between}><div><h3>{plan?.title || '今天想练什么？'}</h3><p>{plan ? `${plan.exercises.length} 个动作 · ${plan.exercises.reduce((n, ex) => n + ex.sets, 0)} 组` : '查看计划或记录一次训练'}</p></div>
        <button className={s.roundAction} aria-label={data.session ? '继续训练' : plan ? '开始今日训练' : '打开训练页'} onClick={train}><CirclePlay size={23}/></button></div>
      {agree && <SegmentedProgress value={weeklyCount / agree.points * 100} label="本周训练约定" segments={7}/>}
      {agree && <small>本周训练 {weeklyCount} / {agree.points} 次</small>}
    </section>}
    <div className={s.tiles}>
      {visible('food') && <button className={`${s.card} ${s.cardButton}`} data-tone="amber" onClick={() => detail('food')}><healthIcons.food size={21}/><b>今日餐桌</b><small>{served ? `已记录 ${served} 餐` : '记录餐点与营养'}</small></button>}
      {visible('medicine') && <button className={`${s.card} ${s.cardButton}`} data-tone="green" onClick={() => detail('medicine')}><healthIcons.medicine size={21}/><b>健康提醒</b><small>{medicines ? `${medicines} 项用药待确认` : '暂无待确认用药'}</small></button>}
    </div>
    {visible('feeling') && <button className={`${s.card} ${s.cardButton}`} onClick={() => detail('feeling')}><span className={s.between}><span className={s.iconText}><HeartPulse size={19}/>身体感受</span><ChevronRight size={16}/></span></button>}
  </>;
}

export default function HealthApp({ onClose, onLiving, onSettings }: { onClose: () => void; onLiving: (view: 'medicine' | 'settings') => void; onSettings: (section: 'api' | 'data') => void }) {
  const [life, setLife] = useState(() => { try { return loadLiving(); } catch { return null; } });
  const [tab, setTab] = useState<Tab>('body'), [view, setView] = useState<View>('main');
  const [dialog, setDialog] = useState<Dialog>(), [detail, setDetail] = useState<HealthKind>('activity');
  const [date, setDate] = useState(today), [logId, setLogId] = useState<string>();
  const [draft, setDraft] = useState(''), [planMode, setPlanMode] = useState(false), [busy, setBusy] = useState(false);
  const [chatReturn, setChatReturn] = useState<View>('main'), [settingsReturn, setSettingsReturn] = useState<View>('main');
  const [toast, setToast] = useState<Toast>(), [error, setError] = useState('');
  const [systemDark, setSystemDark] = useState(false), [device, setDevice] = useState<ReturnType<typeof readSleep>>(null), [synced, setSynced] = useState<number>();
  const [miHealth, setMiHealth] = useState<ReturnType<typeof readMiHealthState>>(null);
  const viewingMiHealth = view === 'settings' || view === 'detail' || (view === 'main' && tab === 'body');
  useEffect(() => {
    if (!viewingMiHealth) return;
    const update = () => { if (!document.hidden) setMiHealth(readMiHealthState()); };
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    const timer = window.setInterval(update, 2000);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
      window.clearInterval(timer);
    };
  }, [viewingMiHealth]);
  const scroll = useRef<HTMLElement>(null), running = useRef(false), audio = useRef<AbortController>(null), pendingRole = useRef<string>(null);
  const dateToday = today(), data = life ? healthData(life) : undefined;
  const deviceSource = data?.settings.displayDeviceSource === 'xiaomi' ? 'xiaomi' : 'health-connect';
  const xiaomi = deviceSource === 'xiaomi' ? miHealth?.snapshot ?? undefined : undefined;
  const roleId = data?.settings.characterId || life?.settings.characterId;
  const characters = loadCharacters(), character = characters.find(entry => entry.id === roleId);
  const user = character && resolveUserIdentity(character.id, 'custom_app:float.health');
  const coach: CoachProfile | undefined = character ? { id: character.id, name: character.name, avatar: character.avatar,
    cover: loadVnScenes(character.id).find(scene => scene.usage === 'cg')?.assetId || loadVnSprites(character.id)[0]?.assetId || character.avatar,
    userName: user?.name || '我', userAvatar: user?.avatarUrl } : undefined;

  const sync = () => {
    const snapshot = hasHealthPermission() ? readSleep() : null;
    setDevice(snapshot);
    setSynced(snapshot?.syncedAt);
  };
  const requestSync = () => { refreshHealth(); sync(); };
  useEffect(() => {
    const update = () => {
      try { setLife(loadLiving()); } catch (e) { setError(captureMessage(e)); }
    };
    const focus = () => { update(); requestSync(); };
    window.addEventListener(LIVING_EVENT, update);
    window.addEventListener('focus', focus);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const change = () => setSystemDark(media.matches);
    media.addEventListener('change', change);
    change();
    focus();
    const timer = window.setInterval(sync, 3000);
    return () => {
      window.removeEventListener(LIVING_EVENT, update);
      window.removeEventListener('focus', focus);
      media.removeEventListener('change', change);
      window.clearInterval(timer);
      if (pendingRole.current) cancelCoach(pendingRole.current);
      audio.current?.abort();
    };
  }, []);
  useEffect(() => { scroll.current?.scrollTo({ top: 0 }); }, [view, tab, detail]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), toast.undo ? 9000 : 3300);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const act = (work: () => void) => {
    try { work(); setError(''); }
    catch (e) { setError(captureMessage(e)); }
  };
  const saved = (text: string, undo?: Toast['undo']) => {
    setDialog(undefined); setToast({ text, undo }); setError('');
    try { setLife(loadLiving()); } catch (e) { setError(captureMessage(e)); }
  };
  const patch = (settings: Partial<HealthSettings>) => act(() => changeHealth(data => { Object.assign(data.settings, settings); }));
  const chooseSettings = () => { setSettingsReturn(view); setView('settings'); setError(''); };
  const selectTab = (current: Tab) => { setTab(current); setView('main'); setError(''); setDate(today()); };
  const openDetail = (kind: HealthKind) => { setDetail(kind); setDate(today()); setView('detail'); };
  const openChat = (plan = false, prefill = '') => {
    if (!coach) { chooseSettings(); return; }
    setPlanMode(plan); setChatReturn(view); setView('chat'); setDraft(prefill); setError('');
  };
  const back = () => {
    setError('');
    if (view === 'main') onClose();
    else if (view === 'chat') setView(chatReturn);
    else if (view === 'settings') setView(settingsReturn);
    else if (view === 'result') setView('history');
    else setView('main');
  };
  const ask = async (mode: 'chat' | 'plan' | 'observation', message?: string) => {
    if (!coach || running.current) return;
    if (message && !message.trim()) return;
    running.current = true;
    pendingRole.current = coach.id;
    setBusy(true); setError('');
    try {
      if (message) {
        changeHealth(current => { current.threads[coach.id] = [...(current.threads[coach.id] || []), { id: lifeId(), at: new Date().toISOString(), role: 'user', text: message.trim() }]; });
        setDraft('');
      }
      await askCoach(coach.id, mode);
    } catch (e) { if (!(e instanceof Error) || e.name !== 'AbortError') setError(captureMessage(e)); }
    finally { running.current = false; pendingRole.current = null; setBusy(false); }
  };
  const speak = async (text?: string) => {
    if (!coach) return;
    const message = text || data?.threads[coach.id]?.slice().reverse().find(entry => entry.role === 'assistant')?.text;
    if (!message) { setToast({ text: '先向私教发送一条消息' }); return; }
    audio.current?.abort();
    audio.current = new AbortController();
    try { await speakCoach(coach.id, message, audio.current.signal); }
    catch (e) { setError(captureMessage(e)); }
  };

  if (!life || !data) return <main className={s.app}><header className={s.header}><button className={s.icon} onClick={onClose} aria-label="返回桌面"><ArrowLeft size={20}/></button><h1>运动健康</h1></header><p role="alert">生活数据无法读取。请通过系统数据管理检查备份。</p></main>;
  const theme = data.settings.theme === 'auto' ? (systemDark ? 'dark' : 'light') : data.settings.theme;
  const main = view === 'main', isFood = view === 'detail' && detail === 'food';
  const title = main ? tabTitles[tab] : view === 'detail' ? (isFood ? '好好吃饭.' : detail === 'activity' ? '活动记录' : healthLabels[detail]) : view === 'chat' ? '私教对话' : viewTitles[view];
  const dateStamp = new Date(dateToday + 'T12:00:00').toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
  const result = data.logs.find(log => log.id === (logId || data.resultId));
  const activePlan = data.plans.find(plan => plan.date === dateToday);
  const agreement = coach && healthAgreements(life, coach.id).find(item => item.link === 'health-agreement:training');
  const add = (record: RecordDraft) => setDialog({ type: 'record', draft: record });
  const plan = (initial: TrainingPlan, original?: TrainingPlan) => setDialog({ type: 'plan', initial, original });
  const log = (initial?: TrainingLog) => setDialog({ type: 'log', initial });

  return <div className={s.app} data-theme={theme} data-palette={data.settings.palette}>
    <header className={s.header}>
      <button className={s.icon} aria-label={main ? '返回桌面' : '返回上一页'} onClick={back}><ArrowLeft size={20}/></button>
      <span>{view === 'session' ? data.session?.title || '训练' : view === 'chat' ? '私教对话' : '运动健康'}</span>
      {main && tab === 'body' && <button className={s.headerAdd} aria-label="手动记录身体数据" onClick={() => add({ kind: 'sleep' })}><Plus size={21}/></button>}
      {view !== 'settings' && view !== 'session' && view !== 'chat' && <button className={s.icon} aria-label="健康设置" onClick={chooseSettings}><Settings2 size={20}/></button>}
    </header>
    <main ref={scroll} className={s.scroll}>
      {(main || view === 'detail' || view === 'settings' || view === 'history' || view === 'result') && <div className={s.heading}>
        {main && <p className={s.eyebrow}>{tabKickers[tab]}{tab === 'body' && ' / ' + dateStamp}</p>}
        {isFood && <p className={s.eyebrow}>NOURISHMENT</p>}
        <h1>{title}</h1>
        {main && tab === 'body' && <p>健康是一件鲜活的小事。</p>}
      </div>}
      {error && <p className={s.error} role="alert">{error}</p>}
      {main && tab === 'body' && <BodyHome date={dateToday} data={data} life={life} device={device} synced={synced} xiaomi={xiaomi} coach={coach} agree={agreement || undefined}
        detail={openDetail} train={() => {
          if (!data.session && !activePlan) return selectTab('training');
          act(() => { if (!data.session) startTraining(activePlan); setTab('training'); setView('session'); });
        }} openCoach={() => { if (coach) openChat(); else selectTab('coach'); }} observe={() => void ask('observation')} busy={busy}/>}
      {main && tab === 'training' && <TrainingHome data={data} date={date} agreement={agreement || undefined} onDate={setDate}
        edit={initial => plan(initial, data.plans.find(item => item.date === initial.date))} log={() => log()}
        history={() => setView('history')} resume={() => setView('session')} coach={() => openChat(true)} act={act}/>}
      {main && tab === 'coach' && <CoachHome data={data} life={life} coach={coach} openChat={() => openChat()} choose={chooseSettings}
        openAgreement={item => setDialog({ type: 'agreement', item })} act={act}/>}
      {view === 'detail' && (isFood ? <NutritionPage date={date} data={data} selectDate={setDate} add={add}/>
        : <HealthDetail kind={detail} data={data} life={life} device={device} xiaomi={xiaomi} date={date} add={add} onMedicine={() => onLiving('medicine')}/>)}
      {view === 'settings' && <HealthSettingsView data={data} coach={coach} characters={characters} patch={patch} act={act} deviceSync={requestSync}
        deviceSources={<XiaomiSettings state={miHealth} source={deviceSource} onSource={displayDeviceSource => patch({ displayDeviceSource })}/>}
        living={() => onLiving('settings')} api={() => onSettings('api')} dataManagement={() => onSettings('data')}/>}
      {view === 'session' && data.session && <TrainingSession session={data.session} data={data} coach={coach?.name} avatar={coach?.avatar} act={act}
        feedback={text => openChat(false, text)} onVoice={data.settings.voice ? () => void speak() : undefined} showResult={() => { setLogId(undefined); setView('result'); }}/>}
      {view === 'history' && <TrainingHistory data={data} edit={log} reuse={initial => plan(initial)} onResult={entry => { setLogId(entry.id); setView('result'); }}/>}
      {view === 'result' && result && <TrainingResult log={result} data={data} edit={() => log(result)} coach={() => openChat(false, '可以陪我回顾刚才的训练吗？')} act={act}/>}
      {view === 'result' && !result && <p>这条训练记录已移除。</p>}
      {view === 'chat' && <CoachChat coach={coach} messages={coach ? data.threads[coach.id] || [] : []} value={draft} change={setDraft}
        send={() => void ask(planMode ? 'plan' : 'chat', draft)} retry={() => void ask(planMode ? 'plan' : 'chat')} busy={busy}
        stop={() => { if (coach) cancelCoach(coach.id); }} plan={initial => plan(initial)} speak={text => void speak(text)} voice={data.settings.voice} planMode={planMode}/>}
    </main>
    {main && <nav className={s.nav} aria-label="运动健康导航">{tabs.map(item => {
      const Icon = item.icon;
      return <button key={item.id} aria-current={tab === item.id ? 'page' : undefined} onClick={() => selectTab(item.id)}><Icon size={20}/><span>{item.label}</span></button>;
    })}</nav>}
    {toast && <div className={s.toast} role="status"><Check size={16}/>{toast.text}{toast.undo && <button type="button" onClick={() => { act(toast.undo!.run); setToast(undefined); }}>{toast.undo.label}</button>}</div>}
    {dialog?.type === 'record' && <RecordSheet draft={dialog.draft} life={life} device={device} onClose={() => setDialog(undefined)} onSaved={saved} onMedicine={() => onLiving('medicine')}/>}
    {dialog?.type === 'plan' && <PlanSheet initial={dialog.initial} original={dialog.original} close={() => setDialog(undefined)} saved={(message, date) => {
      saved(message); setTab('training'); setDate(date); setView('main');
    }}/>}
    {dialog?.type === 'log' && <LogSheet initial={dialog.initial} defaultDate={date <= dateToday ? date : dateToday} close={() => setDialog(undefined)} saved={saved}/>}
    {dialog?.type === 'agreement' && coach && <AgreementSheet item={dialog.item} coach={coach} close={() => setDialog(undefined)} saved={() => saved('已更新健康约定')}/>}
  </div>;
}
