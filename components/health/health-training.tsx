'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Check, ChevronLeft, ChevronRight, CirclePause, CirclePlay, Dumbbell, Minus, Plus, Sparkles, Timer, Volume2, X } from 'lucide-react';
import { HeatmapCalendar, MultiRing } from '@/components/data-viz/charts';
import { lifeId, today, type LifeItem } from '@/lib/living-store';
import { agreementProgress, changeHealth, completedSets, finishTraining, formatMinutes, healthData, healthNumber, isCompletedTraining, pauseTraining, precedingDays, savePlan, startTraining, trainingElapsed, updateTraining, validDay, weekDates } from '@/lib/health-store';
import type { ActiveTraining, Exercise, HealthData, TrainingExercise, TrainingLog, TrainingPlan, TrainingSet } from '@/lib/health-types';
import { Avatar, Empty, Progress, Sheet } from './health-ui';
import s from './health.module.css';

export const blankPlan = (date = today()): TrainingPlan => ({ date, title: '', exercises: [{ name: '', sets: 3, reps: '' }] });
const formPlanAt = (date: string) => healthData().plans.find(plan => plan.date === date);
const freshSet = (): TrainingSet => ({ done: true });
const freshExercise = (): TrainingExercise => ({ name: '', sets: [freshSet()] });
const clock = (ms: number, hours = false) => {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return (hours ? [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60] : [Math.floor(seconds / 60), seconds % 60])
    .map(value => String(value).padStart(2, '0')).join(':');
};

export function TrainingHome({ data, date, agreement, onDate, edit, log, history, resume, coach, act }: {
  data: HealthData; date: string; agreement?: LifeItem; onDate: (date: string) => void;
  edit: (plan: TrainingPlan) => void; log: () => void; history: () => void; resume: () => void; coach: () => void;
  act: (run: () => void) => void;
}) {
  const dates = weekDates(), weekly = data.logs.filter(log => dates.includes(log.date));
  const count = weekly.filter(isCompletedTraining).length, weeklyGoal = agreement?.points;
  const minutes = weekly.reduce((n, log) => n + log.minutes, 0);
  const plan = data.plans.find(item => item.date === date);
  const hasCompleted = data.logs.some(log => log.date === date && plan?.title === log.title && isCompletedTraining(log));
  const heatDates = precedingDays(weekDates().at(-1) ?? today(), 56);
  const points = heatDates.map(day => ({ label: day, value: data.logs.filter(log => log.date === day).length + data.records.filter(record => record.kind === 'activity' && record.date === day).length }));
  return <>
    <section className={s.card} data-tone="blue">
      <div className={s.weekTop}>
        <MultiRing rings={[{ label: '周训练目标', value: weeklyGoal ? agreementProgress(data, agreement!) / weeklyGoal * 100 : 0, color: 'var(--ink)' }]} label={weeklyGoal ? '本周训练目标进度' : '本周训练次数'}>
          <strong>{count}{weeklyGoal ? `/${weeklyGoal}` : ''}</strong><small>本周训练</small>
        </MultiRing>
        <div><small>本周计划</small><h2>{data.plans.some(item => dates.includes(item.date)) ? '一周训练安排' : '自由安排'}</h2><p>累计训练 {minutes} 分钟</p></div>
      </div>
      <div className={s.weekdays}>{dates.map((day, index) => {
        const done = weekly.some(log => log.date === day && isCompletedTraining(log));
        const planned = data.plans.some(item => item.date === day);
        return <button type="button" key={day} aria-pressed={day === date} aria-label={`${day}${done ? ' 已记录训练' : planned ? ' 有训练计划' : ''}`} onClick={() => onDate(day)}><small>{'一二三四五六日'[index]}</small><span data-done={done}>{done ? <Check size={16}/> : planned ? '练' : Number(day.slice(-2))}</span></button>;
      })}</div>
    </section>
    <div className={s.trainingActions}><button className={s.secondary} onClick={log}><Plus size={18}/>手动记录训练</button><button className={s.secondary} onClick={history}>训练历史 <ChevronRight size={16}/></button></div>
    <div className={s.between}><h2>{date === today() ? '今日计划' : date + ' 的计划'}</h2><button className={s.textButton} onClick={() => edit(plan || blankPlan(date))}>{plan ? '调整计划' : '新建计划'}</button></div>
    <section className={s.card}>
      {plan ? <>
        <div className={s.between}><div><small>{hasCompleted ? '已记录本次训练' : `${plan.exercises.length} 个动作 · ${plan.exercises.reduce((sum, ex) => sum + ex.sets, 0)} 组`}</small><h2 className={s.planTitle}>{plan.title}</h2></div><Dumbbell size={23}/></div>
        <ol className={s.exerciseList}>{plan.exercises.map((exercise, index) => <li key={index}><span><small>{String(index + 1).padStart(2, '0')}</small>{exercise.name}</span><small>{exercise.sets} × {exercise.reps}</small></li>)}</ol>
      </> : <Empty>给这一天安排一组动作，或直接开始自由训练。</Empty>}
      <button className={s.primary} onClick={() => data.session ? resume() : act(() => { startTraining(plan); resume(); })}><CirclePlay size={18}/>{data.session ? '继续训练' : plan ? '开始训练' : '开始自由训练'}</button>
    </section>
    <button className={`${s.card} ${s.cardButton}`} data-tone="mint" onClick={coach}><span className={s.between}><span className={s.iconText}><Sparkles size={19}/><b>让他安排训练</b></span><ChevronRight size={17}/></span><p>告诉私教你的目标、器械和可用时间。</p></button>
    <section className={s.card}><div className={s.between}><h2>运动足迹</h2><small>近八周</small></div>
      <HeatmapCalendar points={points} label="近八周运动与训练记录" onSelect={point => onDate(point.label)}/>
    </section>
  </>;
}

export function PlanSheet({ initial, original, close, saved }: { initial: TrainingPlan; original?: TrainingPlan; close: () => void; saved: (message: string, date: string) => void }) {
  const [exercises, setExercises] = useState(initial.exercises);
  const [error, setError] = useState(''), [confirm, setConfirm] = useState(false);
  const [replaceDate, setReplaceDate] = useState('');
  const patch = (index: number, update: Partial<Exercise>) => setExercises(list => list.map((item, i) => i === index ? { ...item, ...update } : item));
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget), date = String(form.get('date'));
    const plan = { date, title: String(form.get('title')), exercises };
    try {
      const existing = formPlanAt(date);
      if (existing && original?.date !== date && replaceDate !== date) {
        setReplaceDate(date);
        return;
      }
      savePlan(plan, original?.date);
      saved('已填入训练页', date);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return <Sheet title={original ? '调整训练计划' : '训练计划草稿'} onClose={close}>
    <form className={s.form} onSubmit={save}>
      <div className={s.columns}><label>计划名称<input name="title" defaultValue={initial.title} required maxLength={80}/></label><label>计划日期<input type="date" name="date" defaultValue={initial.date} required onChange={() => setReplaceDate('')}/></label></div>
      <fieldset><legend>动作、组数与次数</legend>{exercises.map((exercise, index) => <div className={s.planInputs} key={index}>
        <label>动作 {index + 1}<input aria-label={`动作 ${index + 1}`} value={exercise.name} required maxLength={60} onChange={event => patch(index, { name: event.target.value })}/></label>
        <label>组数<input type="number" min={1} max={30} required value={exercise.sets || ''} onChange={event => patch(index, { sets: Number(event.target.value) })}/></label>
        <label>次数<input value={exercise.reps} required placeholder="8–12" maxLength={7} onChange={event => patch(index, { reps: event.target.value })}/></label>
        <button type="button" className={s.icon} aria-label={`移除动作 ${index + 1}`} disabled={exercises.length === 1} onClick={() => setExercises(list => list.filter((_, i) => i !== index))}><X size={17}/></button>
      </div>)}</fieldset>
      <button type="button" className={s.secondary} disabled={exercises.length >= 20} onClick={() => setExercises(list => [...list, { name: '', sets: 3, reps: '' }])}><Plus size={16}/>添加动作</button>
      {replaceDate && <p className={s.inlineNote}>{replaceDate} 已有计划。再次确认将替换当天计划。</p>}
      {original && (confirm ? <button type="button" className={s.danger} onClick={() => {
        try { changeHealth(data => { data.plans = data.plans.filter(item => item.date !== original.date); }); saved('已删除训练计划', original.date); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      }}>确认删除计划</button> : <button type="button" className={s.danger} onClick={() => setConfirm(true)}>删除计划</button>)}
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.stickySave}><button className={s.primary}>{replaceDate ? '确认替换' : '确认填入训练页'}</button></div>
    </form>
  </Sheet>;
}

function SetRows({ exercise, change }: { exercise: TrainingExercise; change: (index: number, patch: Partial<TrainingSet>) => void }) {
  return <div className={s.setTable}>
    <div className={s.setHeading}><span>组数</span><span>重量 kg</span><span>次数</span><span>完成</span></div>
    {exercise.sets.map((set, index) => <div className={s.setRow} key={index}>
      <span>{index + 1}</span>
      <input aria-label={`第 ${index + 1} 组重量`} type="number" inputMode="decimal" min={0} max={1000} step="any" value={set.weight ?? ''} placeholder="—" onChange={event => {
        const { value, valueAsNumber } = event.target;
        if (value === '' || (valueAsNumber >= 0 && valueAsNumber <= 1000)) change(index, { weight: value === '' ? undefined : valueAsNumber });
      }}/>
      <input aria-label={`第 ${index + 1} 组次数`} type="number" inputMode="numeric" min={1} max={999} value={set.reps ?? ''} placeholder="—" onChange={event => {
        const { value, valueAsNumber } = event.target;
        if (value === '' || (Number.isInteger(valueAsNumber) && valueAsNumber >= 1 && valueAsNumber <= 999)) change(index, { reps: value === '' ? undefined : valueAsNumber });
      }}/>
      <label className={s.setCheck}><input type="checkbox" aria-label={`完成第 ${index + 1} 组`} checked={set.done} onChange={event => change(index, { done: event.target.checked })}/></label>
    </div>)}
  </div>;
}
const changeSet = (exercise: TrainingExercise, index: number, patch: Partial<TrainingSet>) => {
  exercise.sets[index] = { ...exercise.sets[index], ...patch };
};

export function LogSheet({ initial, defaultDate = today(), close, saved }: {
  initial?: TrainingLog; defaultDate?: string; close: () => void;
  saved: (message: string, undo?: { label: string; run: () => void }) => void;
}) {
  const [exercises, setExercises] = useState<TrainingExercise[]>(() => initial?.exercises.length ? structuredClone(initial.exercises) : [freshExercise()]);
  const [error, setError] = useState(''), [confirm, setConfirm] = useState(false);
  const update = (index: number, change: (exercise: TrainingExercise) => void) => setExercises(list => list.map((exercise, i) => {
    if (i !== index) return exercise;
    const next = { ...exercise, sets: [...exercise.sets] }; change(next); return next;
  }));
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget), date = String(form.get('date')), title = String(form.get('title')).trim();
    try {
      if (!title || !validDay(date, today())) throw Error('请填写训练名称和有效日期');
      const actual = exercises.flatMap(exercise => {
        if (!exercise.name.trim() && exercise.sets.some(set => set.reps !== undefined || set.weight !== undefined)) throw Error('请为已填写的组填写动作名称');
        if (!exercise.name.trim()) return [];
        if (exercise.sets.some(set => set.done && !set.reps)) throw Error('请填写已完成组的次数');
        return [{ ...exercise, name: exercise.name.trim() }];
      });
      if (!actual.length && !initial) throw Error('请至少写下一项训练动作');
      const log: TrainingLog = {
        id: initial?.id || lifeId(), date, title, minutes: healthNumber(form.get('minutes'), initial?.source === 'session' ? 0 : 1, 1440, true)!,
        exercises: actual, source: initial?.source || 'manual', note: String(form.get('note')).trim(),
        rpe: healthNumber(form.get('rpe'), 1, 10), updatedAt: new Date().toISOString(),
      };
      changeHealth(data => { data.logs = [...data.logs.filter(item => item.id !== log.id), log]; });
      saved('已保存训练记录');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return <Sheet title={initial ? '编辑训练记录' : '手动记录训练'} onClose={close}>
    <form className={s.form} onSubmit={save}>
      <label>训练名称<input name="title" required maxLength={80} defaultValue={initial?.title}/></label>
      <div className={s.columns}><label>训练日期<input name="date" type="date" required max={today()} defaultValue={initial?.date || defaultDate}/></label><label>时长（分钟）<input name="minutes" type="number" required min={initial?.source === 'session' ? 0 : 1} max={1440} defaultValue={initial?.minutes}/></label></div>
      {exercises.map((exercise, index) => <fieldset className={s.logExercise} key={index}><legend>动作 {index + 1}</legend>
        <div className={s.actions}><label>动作名称<input required={!initial || Boolean(exercise.name)} maxLength={60} value={exercise.name} onChange={event => update(index, item => { item.name = event.target.value; })}/></label>
          <button type="button" className={s.icon} aria-label={`移除动作 ${index + 1}`} disabled={exercises.length === 1} onClick={() => setExercises(list => list.filter((_, i) => i !== index))}><X size={17}/></button></div>
        <SetRows exercise={exercise} change={(i, patch) => update(index, item => changeSet(item, i, patch))}/>
        <div className={s.actions}><button type="button" className={s.textButton} disabled={exercise.sets.length >= 30} onClick={() => update(index, item => item.sets.push(freshSet()))}><Plus size={16}/>加一组</button>
          <button type="button" className={s.textButton} disabled={exercise.sets.length <= 1} onClick={() => update(index, item => item.sets.pop())}><Minus size={16}/>删末组</button></div>
      </fieldset>)}
      <button type="button" className={s.secondary} disabled={exercises.length >= 20} onClick={() => setExercises(list => [...list, freshExercise()])}><Plus size={17}/>添加动作</button>
      <label>主观用力 RPE（选填）<input type="number" name="rpe" min={1} max={10} defaultValue={initial?.rpe}/></label>
      <label>感受与备注（选填）<textarea name="note" maxLength={1500} rows={2} defaultValue={initial?.note}/></label>
      {error && <p className={s.error} role="alert">{error}</p>}
      {initial && (confirm ? <button type="button" className={s.danger} onClick={() => {
        try {
          changeHealth(data => { data.logs = data.logs.filter(item => item.id !== initial.id); if (data.resultId === initial.id) data.resultId = undefined; });
          saved('已删除训练记录', { label: '撤销', run: () => { changeHealth(data => { if (!data.logs.some(item => item.id === initial.id)) data.logs.push(initial); }); } });
        } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      }}>确认删除记录</button> : <button type="button" className={s.danger} onClick={() => setConfirm(true)}>删除记录</button>)}
      <div className={s.stickySave}><button className={s.primary}>保存训练记录</button></div>
    </form>
  </Sheet>;
}

export function TrainingSession({ session, data, coach, avatar, feedback, onVoice, showResult, act }: {
  session: ActiveTraining; data: HealthData; coach?: string; avatar?: string | null;
  feedback: (message: string) => void; onVoice?: () => void; showResult: () => void; act: (run: () => void) => void;
}) {
  const [now, setNow] = useState(Date.now()), [confirm, setConfirm] = useState(false);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const interval = window.setInterval(tick, 500);
    window.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(interval); window.removeEventListener('visibilitychange', tick); };
  }, []);
  const exercise = session.exercises[session.index];
  const previous = data.logs.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .flatMap(log => log.exercises.filter(item => item.name === exercise.name)).flatMap(item => item.sets).find(set => set.done && set.reps);
  const done = session.exercises.flatMap(item => item.sets).filter(set => set.done).length;
  const total = session.exercises.flatMap(item => item.sets).length;
  const rest = session.status === 'paused' ? session.restRemaining ?? 0 : Math.max(0, (session.restUntil ?? 0) - now);
  const update = (change: (active: ActiveTraining) => void) => act(() => updateTraining(session.id, change));
  const end = () => act(() => { finishTraining(session.id); showResult(); });
  const atLast = session.index === session.exercises.length - 1;
  return <>
    <div className={s.between}><p className={s.eyebrow}>TRAINING SESSION</p><button className={s.textButton} onClick={() => setConfirm(true)}>结束</button></div>
    <section className={`${s.card} ${s.timer}`}>
      <div className={s.between}><span>{session.title}</span><button className={s.icon} aria-label={session.status === 'active' ? '暂停训练' : '继续计时'} onClick={() => act(() => pauseTraining(session.id))}>{session.status === 'active' ? <CirclePause size={23}/> : <CirclePlay size={23}/>}</button></div>
      <strong>{clock(trainingElapsed(session, now), true)}</strong>
      <div className={s.between}><small>动作 {session.index + 1} / {session.exercises.length}</small><small>完成 {done} / {total} 组</small></div><Progress count={done} total={total} label="已完成组数"/>
    </section>
    <section className={s.card}>
      <div className={s.between}><small className={s.eyebrow}>EXERCISE {String(session.index + 1).padStart(2, '0')}</small><Dumbbell size={22}/></div>
      {exercise.target ? <h2>{exercise.name}</h2> : <label className={s.form}>动作名称<input aria-label="当前动作名称" maxLength={60} value={exercise.name} onChange={event => update(active => { active.exercises[active.index].name = event.target.value; })}/></label>}
      {previous ? <p>上次 {previous.weight === undefined ? '' : previous.weight + ' kg × '}{previous.reps} 次</p> : exercise.target && <p>计划每组 {exercise.target} 次</p>}
      <SetRows exercise={exercise} change={(i, patch) => update(active => {
        const item = active.exercises[active.index];
        if (patch.done && (!item.name.trim() || !item.sets[i].reps)) throw Error('请填写动作名称和次数再勾选完成');
        changeSet(item, i, patch);
        if (patch.done) {
          if (active.status === 'active') active.restUntil = Date.now() + 90000;
          else active.restRemaining = 90000;
        }
      })}/>
      <div className={s.actions}><button className={s.textButton} disabled={exercise.sets.length >= 30} onClick={() => update(active => active.exercises[active.index].sets.push({ reps: exercise.sets.at(-1)?.reps, done: false }))}><Plus size={16}/>加一组</button>
        <button className={s.textButton} disabled={exercise.sets.length <= 1 || Boolean(exercise.sets.at(-1)?.done)} onClick={() => update(active => active.exercises[active.index].sets.pop())}><Minus size={16}/>删末组</button></div>
    </section>
    <section className={s.card} data-tone="mint"><div className={s.between}><h2 className={s.iconText}><Timer size={19}/>组间休息</h2><strong className={s.restTime}>{clock(Math.ceil(rest / 1000) * 1000)}</strong></div>
      <Progress count={rest} total={90000} label="组间休息剩余时间"/>
      {rest > 0 && <button className={s.textButton} onClick={() => update(active => { active.restUntil = undefined; active.restRemaining = undefined; })}>跳过休息</button>}
    </section>
    {coach && <section className={s.card}><div className={s.between}><div className={s.iconText}><Avatar asset={avatar} name={coach}/><div><h2>{coach}陪你训练</h2><small>私教陪练</small></div></div>{onVoice && <button className={s.icon} onClick={onVoice} aria-label="播放私教语音"><Volume2 size={21}/></button>}</div>
      <p>{rest > 0 ? '休息一下，准备好再做下一组。' : '有问题时，可以随时问他。'}</p>
      <div className={s.quickCoach}>{['有点累了', '动作不太懂', '想调整重量'].map(text => <button key={text} onClick={() => feedback(text)}>{text}</button>)}</div>
    </section>}
    <div className={s.actions}>
      <button className={s.secondary} disabled={session.index === 0} onClick={() => update(active => { active.index -= 1; })}><ChevronLeft size={17}/>上一个</button>
      {atLast && !exercise.target && session.exercises.length < 20
        ? <button className={s.secondary} onClick={() => update(active => { active.exercises.push({ name: '', sets: [{ done: false }] }); active.index += 1; })}><Plus size={17}/>添加动作</button>
        : <button className={s.primary} onClick={() => atLast ? setConfirm(true) : update(active => { active.index += 1; })}>{atLast ? '结束训练' : '下一个动作'}<ChevronRight size={17}/></button>}
    </div>
    {confirm && <Sheet title="结束本次训练？" onClose={() => setConfirm(false)}><p>已完成的组数和有效时长会保存到训练历史，并出现在生活日历。</p><div className={s.actions}><button className={s.secondary} onClick={() => setConfirm(false)}>继续练习</button><button className={s.primary} onClick={end}>结束并保存</button></div></Sheet>}
  </>;
}

export function TrainingHistory({ data, edit, reuse, onResult }: { data: HealthData; edit: (log: TrainingLog) => void; reuse: (plan: TrainingPlan) => void; onResult: (log: TrainingLog) => void }) {
  const logs = data.logs.slice().sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  return <section className={s.card}><h2>训练历史</h2>{logs.length ? logs.map(log => <div key={log.id} className={s.logHistory}>
    <button className={s.historyRow} onClick={() => onResult(log)}><span><small>{log.date} · {log.source === 'manual' ? '手动记录' : '计时训练'}</small><b>{log.title}</b><small>{formatMinutes(log.minutes)} · {completedSets(log)} 组完成</small></span><ChevronRight size={16}/></button>
    <div className={s.actions}><button className={s.textButton} onClick={() => edit(log)}>编辑记录</button>{log.exercises.length > 0 && <button className={s.textButton} onClick={() => reuse({ title: log.title, date: today(), exercises: log.exercises.map(exercise => ({ name: exercise.name, sets: exercise.sets.length, reps: exercise.target || String(exercise.sets.find(set => set.done && set.reps)?.reps || '') })) })}>复用为计划</button>}</div>
  </div>) : <Empty>完成训练或手动补录后，会在这里看到记录。</Empty>}</section>;
}

export function TrainingResult({ log, data, edit, coach, act }: { log: TrainingLog; data: HealthData; edit: () => void; coach: () => void; act: (run: () => void) => void }) {
  const completed = log.exercises.filter(item => item.sets.some(set => set.done));
  const best = completed.filter(exercise => {
    const past = data.logs.filter(item => item.id !== log.id && item.date < log.date).flatMap(item => item.exercises.filter(item => item.name === exercise.name)).flatMap(item => item.sets).filter(set => set.done && set.weight !== undefined);
    return past.length && exercise.sets.some(set => set.done && set.weight !== undefined && set.weight > Math.max(...past.map(item => item.weight!)));
  });
  return <>
    <section className={s.card} data-tone="mint"><p className={s.eyebrow}>TRAINING RECAP</p><h2>{log.title}</h2><strong className={s.bigMetric}>{formatMinutes(log.minutes)}</strong>
      <p>{completed.length} 个动作 · {completedSets(log)} 组完成</p><small>{log.date} · 已保存至训练历史及生活日历</small>
    </section>
    {!!best.length && <section className={s.card}><h2>重量突破</h2><p>{best.map(item => item.name).join('、')}</p></section>}
    <section className={s.card}><h2>实际记录</h2>{log.exercises.map((exercise, index) => <div className={s.listRow} key={index}><b>{exercise.name}</b><span>{exercise.sets.filter(set => set.done).map(set => [set.weight !== undefined && set.weight + ' kg', set.reps && set.reps + ' 次'].filter(Boolean).join(' × ')).filter(Boolean).join(' / ') || '暂无完成组'}</span></div>)}{log.note && <p>{log.note}</p>}
      <div className={s.actions}><button className={s.textButton} onClick={edit}>编辑记录</button><button className={s.textButton} onClick={coach}>请私教回顾</button></div>
    </section>
    <button className={s.secondary} onClick={() => act(() => {
      changeHealth((_, life) => {
        if (life.items.some(item => item.link === `health-training:${log.id}`)) return;
        life.items.push({ id: lifeId(), createdAt: new Date().toISOString(), checks: [], kind: 'gift', title: log.title, date: log.date, note: `训练 · ${formatMinutes(log.minutes)} · ${completedSets(log)} 组`, status: 'done', points: 0, link: `health-training:${log.id}`, giftType: 'real' });
      });
    })}>收藏到生活珍藏</button>
  </>;
}
