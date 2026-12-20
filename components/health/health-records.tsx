'use client';

import { useState, type FormEvent } from 'react';
import { Check, ChevronRight, Plus } from 'lucide-react';
import { CapsuleBar } from '@/components/data-viz/charts';
import { LivingAsset } from '@/components/living/living-bond';
import { changeHealth, dayOffset, formatMinutes, healthLabels, healthNumber, medicinesDue, periodStatus, precedingDays, saveHealthRecord, sleepMinutes, sleepOn, ownerSleepOn, validDay, activityTotals, ownerActivityTotals } from '@/lib/health-store';
import { healthKinds, type HealthData, type HealthKind, type HealthRecord } from '@/lib/health-types';
import { formatIsoDate } from '@/lib/calendar-utils';
import { lifeDue, lifeId, lifeMedicineTaken, today, type LifeData } from '@/lib/living-store';
import { buildMenstrualDayMap, cancelCurrentPeriodStart, deleteMenstrualRecord, loadMenstrualConfig, loadMenstrualRecords, saveManualPeriod, type MenstrualRecord } from '@/lib/menstrual-storage';
import { saveThemeAssetFromBlob } from '@/lib/theme-storage';
import type { readSleep } from '@/lib/perception/bridge';
import { macros } from './health-nutrition';
import { Empty, healthIcons, healthTones, Sheet } from './health-ui';
import { XiaomiWorkouts } from './health-xiaomi';
import type { MiHealthSnapshot } from '@/lib/mi-health';
import s from './health.module.css';

export type PeriodEntry = Pick<MenstrualRecord, 'id' | 'startDate' | 'endDate' | 'flow' | 'symptoms'>;
export type RecordDraft = { kind: HealthKind; record?: HealthRecord; period?: PeriodEntry; date?: string; itemId?: string };
type Undo = { label: string; run: () => void };

const mealOptions = ['早餐', '午餐', '晚餐', '加餐'];
const feelingOptions = ['疲劳', '酸痛', '不适', '有精神'];
const currentTime = () => new Date().toTimeString().slice(0, 5);
const value = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export function RecordSheet({ draft, life, device, onClose, onSaved, onMedicine }: {
  draft: RecordDraft; life: LifeData; device: ReturnType<typeof readSleep>; onClose: () => void; onSaved: (text: string, undo?: Undo) => void; onMedicine: () => void;
}) {
  const [kind, setKind] = useState(draft.kind);
  const [error, setError] = useState('');
  const [recordDate, setRecordDate] = useState(draft.period?.startDate || draft.record?.date || draft.date || today());
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const record = draft.record?.kind === kind ? draft.record : undefined;
  const period = kind === 'period' ? draft.period : undefined;
  const deviceConflict = kind === 'sleep' && !record && device && formatIsoDate(new Date(device.endAt)) === recordDate;
  const medicines = life.items.filter(item => item.kind === 'medicine' && (item.status !== 'archived' || (record?.kind === 'medicine' && item.id === record.itemId)));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const date = value(form, 'date'), note = value(form, 'note');
    setError('');
    setPending(true);
    try {
      if (!validDay(date, today())) throw Error('请选择今天或更早的有效日期');
      const time = value(form, 'time');
      if (date === today() && time > currentTime()) throw Error('记录时间不能晚于现在');
      if (kind === 'period') {
        const endDate = value(form, 'endDate');
        if (endDate && (!validDay(endDate, today()) || endDate < date)) throw Error('结束日期应在开始日期之后，且不晚于今天');
        saveManualPeriod({ id: period?.id, startDate: date, endDate, flow: value(form, 'flow'), symptoms: note });
      } else {
        const base = { id: record?.id ?? lifeId(), date, note, updatedAt: new Date().toISOString() };
        switch (kind) {
          case 'sleep': {
            const start = value(form, 'start'), end = value(form, 'end');
            if (deviceConflict && !form.has('preferManual')) throw Error('请确认采用这条手动睡眠记录');
            if (date === today() && end > currentTime()) throw Error('起床时间不能晚于现在');
            saveHealthRecord({ ...base, kind, start, end, minutes: sleepMinutes(date, start, end), feeling: value(form, 'feeling') });
            break;
          }
          case 'activity': {
            const title = value(form, 'title');
            if (!title) throw Error('请填写运动类型');
            saveHealthRecord({ ...base, kind, title, time, minutes: healthNumber(form.get('minutes'), 1, 1440, true)!,
              intensity: value(form, 'intensity'), steps: healthNumber(form.get('steps'), 0, 200000), calories: healthNumber(form.get('calories'), 0, 20000) });
            break;
          }
          case 'food': {
            const calories = healthNumber(form.get('calories'), 0, 20000, false, false);
            const protein = healthNumber(form.get('protein'), 0, 5000, false, false);
            const carbs = healthNumber(form.get('carbs'), 0, 5000, false, false);
            const fat = healthNumber(form.get('fat'), 0, 5000, false, false);
            const photo = form.get('photo') as File | null;
            if (photo?.size && (!photo.type.startsWith('image/') || photo.size > 12 * 1024 * 1024)) throw Error('请选择不超过 12 MB 的图片');
            if (!note && !photo?.size && !(record?.kind === 'food' && record.photo && !form.has('removePhoto'))
              && [calories, protein, carbs, fat].every(item => item === undefined)) throw Error('请填写餐点、照片或一项营养数据');
            const asset = photo?.size ? await saveThemeAssetFromBlob(photo, 'bg', 'health-meal:' + lifeId()) : record?.kind === 'food' && !form.has('removePhoto') ? record.photo : undefined;
            saveHealthRecord({ ...base, kind, meal: value(form, 'meal'), time, calories, protein, carbs, fat, photo: asset });
            break;
          }
          case 'medicine': {
            const item = medicines.find(m => m.id === value(form, 'itemId'));
            const chosen = item || (record?.kind === 'medicine' && !medicines.some(entry => entry.id === record.itemId) ? { id: record.itemId, title: record.title } : undefined);
            if (!chosen) throw Error('请选择生活中的用药计划');
            saveHealthRecord({ ...base, kind, itemId: chosen.id, title: chosen.title, time, dose: value(form, 'dose') });
            break;
          }
          case 'feeling': {
            const tags = form.getAll('tag').map(String);
            if (!tags.length && !note) throw Error('请选择一种感受或写下备注');
            saveHealthRecord({ ...base, kind, tags });
            break;
          }
        }
      }
      onSaved('已保存记录');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setPending(false); }
  };
  const remove = () => {
    try {
      if (record) {
        changeHealth(data => { data.records = data.records.filter(entry => entry.id !== record.id); });
        onSaved('已删除记录', { label: '撤销', run: () => saveHealthRecord(record) });
      }
      if (period) {
        if (period.id === 'current') cancelCurrentPeriodStart(period.startDate);
        else deleteMenstrualRecord(period.id);
        onSaved('已删除经期记录', { label: '撤销', run: () => { saveManualPeriod({ ...period, id: period.id === 'current' ? undefined : period.id, flow: period.flow ?? '', symptoms: period.symptoms ?? '' }); } });
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return <Sheet title={draft.record || draft.period ? '编辑记录' : '记下一点日常.'} onClose={onClose}>
    {!(draft.record || draft.period) && <div className={s.kindGrid} aria-label="记录类别">{healthKinds.map(key => {
      const Icon = healthIcons[key];
      return <button key={key} type="button" data-tone={healthTones[key]} aria-pressed={key === kind} onClick={() => { setKind(key); setError(''); }}><Icon size={22}/>{healthLabels[key]}</button>;
    })}</div>}
    <form key={kind} className={s.form} onSubmit={save}>
      <label className={s.dateField}><span>{kind === 'sleep' ? '起床日期' : kind === 'period' ? '经期开始' : '记录日期'}</span><input name="date" type="date" required max={today()} value={recordDate} onChange={event => setRecordDate(event.target.value)}/></label>
      {kind === 'sleep' && <>
        <div className={s.columns}><label>入睡时间<input type="time" name="start" required defaultValue={record?.kind === 'sleep' ? record.start : ''}/></label><label>起床时间<input type="time" name="end" required defaultValue={record?.kind === 'sleep' ? record.end : ''}/></label></div>
        {deviceConflict && <label className={s.check}><input type="checkbox" name="preferManual" required/>当天已有 Health Connect 睡眠，优先使用这条手动记录</label>}
        <small>入睡时间晚于起床时间时，按前一晚入睡记录。</small>
        <fieldset><legend>醒来时的感受</legend><div className={s.choiceGrid}>{['疲惫', '一般', '舒适'].map(item => <label key={item}><input type="radio" name="feeling" value={item} defaultChecked={record?.kind === 'sleep' && record.feeling === item}/>{item}</label>)}</div></fieldset>
      </>}
      {kind === 'activity' && <>
        <label>运动类型<input name="title" required maxLength={60} placeholder="如快走、骑行、瑜伽" defaultValue={record?.kind === 'activity' ? record.title : ''}/></label>
        <div className={s.columns}><label>开始时间<input name="time" type="time" required defaultValue={record?.kind === 'activity' ? record.time : currentTime()}/></label><label>时长（分钟）<input name="minutes" type="number" required min={1} max={1440} defaultValue={record?.kind === 'activity' ? record.minutes : ''}/></label></div>
        <label>强度<select name="intensity" defaultValue={record?.kind === 'activity' ? record.intensity : ''}><option value="">未填写</option>{['轻松', '适中', '较高'].map(item => <option key={item}>{item}</option>)}</select></label>
        <div className={s.columns}><label>步数（选填）<input name="steps" type="number" min={0} max={200000} defaultValue={record?.kind === 'activity' ? record.steps : undefined}/></label><label>消耗 kcal（选填）<input name="calories" type="number" min={0} max={20000} defaultValue={record?.kind === 'activity' ? record.calories : undefined}/></label></div>
      </>}
      {kind === 'period' && <div className={s.columns}><label>经期结束（选填）<input name="endDate" type="date" max={today()} defaultValue={period?.endDate || ''}/></label><label>流量（选填）<select name="flow" defaultValue={period?.flow || ''}><option value="">未填写</option>{['少', '中', '多'].map(item => <option key={item}>{item}</option>)}</select></label></div>}
      {kind === 'food' && <>
        <div className={s.columns}><label>餐次<select name="meal" defaultValue={record?.kind === 'food' ? record.meal : '午餐'}>{mealOptions.map(item => <option key={item}>{item}</option>)}</select></label>
          <label>用餐时间<input name="time" type="time" defaultValue={record?.kind === 'food' ? record.time : currentTime()}/></label></div>
        <label>估算热量 kcal（选填）<input name="calories" type="number" step="0.1" min={0} max={20000} defaultValue={record?.kind === 'food' ? record.calories : undefined}/></label>
        <div className={s.nutritionFields}>{macros.map(([key, label]) => <label key={key}>{label}（g）<input name={key} type="number" min={0} max={5000} step="0.1" defaultValue={record?.kind === 'food' ? record[key] : undefined}/></label>)}</div>
        {record?.kind === 'food' && record.photo && <label className={s.check}><input type="checkbox" name="removePhoto"/>移除原照片</label>}
        <label>餐桌照片（选填）<input name="photo" type="file" accept="image/*"/></label>
      </>}
      {kind === 'medicine' && <>
        <label>用药计划<select name="itemId" required defaultValue={record?.kind === 'medicine' ? record.itemId : draft.itemId || ''}><option value="">请选择</option>{medicines.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          {record?.kind === 'medicine' && !medicines.some(item => item.id === record.itemId) && <option value={record.itemId} disabled>{record.title}（计划已移除）</option>}</select></label>
        {!medicines.length && <button type="button" className={s.textButton} onClick={onMedicine}>去生活添加用药计划 <ChevronRight size={16}/></button>}
        <div className={s.columns}><label>服用时间<input type="time" name="time" required defaultValue={record?.kind === 'medicine' ? record.time : currentTime()}/></label><label>实际剂量（选填）<input name="dose" maxLength={80} defaultValue={record?.kind === 'medicine' ? record.dose : ''}/></label></div>
      </>}
      {kind === 'feeling' && <fieldset><legend>此刻的感受</legend><div className={s.choiceGrid}>{feelingOptions.map(tag => <label key={tag}><input type="checkbox" name="tag" defaultChecked={record?.kind === 'feeling' && record.tags.includes(tag)} value={tag}/>{tag}</label>)}</div></fieldset>}
      <label>{kind === 'period' ? '症状与备注' : kind === 'food' ? '吃了什么（选填）' : '备注（选填）'}<textarea name="note" maxLength={1500} defaultValue={period?.symptoms || record?.note || ''} placeholder="还想记下些什么？" rows={2}/></label>
      <p className={s.inlineNote}>记录保存在本机，私教仅按角色授权读取摘要。</p>
      {error && <p className={s.error} role="alert">{error}</p>}
      {(record || period) && (confirmDelete ? <div className={s.actions}><button type="button" className={s.secondary} onClick={() => setConfirmDelete(false)}>取消删除</button><button type="button" className={s.danger} onClick={remove}>确认删除</button></div>
        : <button type="button" className={s.danger} disabled={pending} onClick={() => setConfirmDelete(true)}>删除记录</button>)}
      <div className={s.stickySave}><button className={s.primary} disabled={pending || (kind === 'medicine' && !medicines.length && record?.kind !== 'medicine')}>{pending ? '正在保存…' : '保存记录'}</button></div>
    </form>
  </Sheet>;
}

export function PeriodDial({ days, cycle }: { days?: number; cycle: number }) {
  return <div className={s.periodDial} aria-label={days ? `周期第 ${days} 天` : '暂无周期记录'}>
    {Array.from({ length: 28 }, (_, i) => <i key={i} data-current={days !== undefined && Math.min(27, Math.floor((days - 1) / cycle * 28)) === i} style={{ transform: `rotate(${i * 360 / 28}deg) translateY(-2.05rem)` }}/>)}
    <strong>{days ?? '—'}</strong><small>周期日</small>
  </div>;
}

function recordSummary(record: HealthRecord) {
  switch (record.kind) {
    case 'sleep': return `${record.start}–${record.end} · ${formatMinutes(record.minutes)}${record.feeling ? ' · ' + record.feeling : ''}`;
    case 'activity': return `${record.title} · ${record.time} · ${record.minutes} 分钟${record.intensity ? ' · ' + record.intensity : ''}${record.steps !== undefined ? ' · ' + record.steps + ' 步' : ''}${record.calories !== undefined ? ' · ' + record.calories + ' kcal' : ''}`;
    case 'food': return record.meal + (record.calories !== undefined ? ` · 约 ${record.calories} kcal` : '');
    case 'medicine': return `${record.title} · ${record.time}${record.dose ? ' · ' + record.dose : ''}`;
    case 'feeling': return record.tags.join('、') || '身体感受';
  }
}

export function HealthDetail({ kind, data, life, device, xiaomi, date, add, onMedicine }: {
  kind: HealthKind; data: HealthData; life: LifeData; device: ReturnType<typeof readSleep>; xiaomi?: MiHealthSnapshot; date: string;
  add: (draft: RecordDraft) => void; onMedicine: () => void;
}) {
  const days = precedingDays(date, 7);
  const sleep = ownerSleepOn(data, date, device, xiaomi), period = periodStatus(date), activity = ownerActivityTotals(data, date, xiaomi);
  const records = data.records.filter(r => r.kind === kind).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  const config = loadMenstrualConfig(), periodRecords: PeriodEntry[] = loadMenstrualRecords();
  if (config.currentPeriodStartDate) periodRecords.unshift({ id: 'current', startDate: config.currentPeriodStartDate, endDate: '', ...config.currentPeriodDetails });
  const cycleDays = Array.from({ length: 14 }, (_, i) => dayOffset(date, i - 6));
  const cycleMap = buildMenstrualDayMap(cycleDays[0], cycleDays[13], loadMenstrualRecords(), config);
  const medicine = life.items.filter(item => item.kind === 'medicine' && lifeDue(item, date));
  return <>
    <section className={s.card} data-tone={healthTones[kind]}>
      <div className={s.between}><h2>{kind === 'activity' ? '活动记录' : healthLabels[kind]}</h2><button className={s.secondary} onClick={() => add({ kind, date })}><Plus size={16}/>记一笔</button></div>
      {kind === 'sleep' && <><strong className={s.bigMetric}>{sleep?.minutes !== undefined ? formatMinutes(sleep.minutes) : '—'}</strong>
        <p>{sleep ? [sleep.start && sleep.end && `${sleep.start}–${sleep.end}`, sleep.minutes === undefined && '缺少有效时长', sleep.feeling, sleep.source].filter(Boolean).join(' · ') : '这一天还没有睡眠记录'}</p>
        <CapsuleBar label="七日睡眠" points={days.map(day => ({ label: day.slice(5), value: ownerSleepOn(data, day, device, xiaomi)?.minutes ?? Number.NaN }))} formatValue={n => Number.isFinite(n) ? formatMinutes(n) : '无记录'}/></>}
      {kind === 'activity' && <><p>{[activity.steps !== undefined && activity.steps.toLocaleString() + ' 步' + (activity.stepsSource === '小米运动健康' ? '（小米）' : ''), activity.minutes !== undefined && activity.minutes + ' 分钟', activity.calories !== undefined && activity.calories + ' kcal'].filter(Boolean).join(' · ') || '这一天还没有活动记录'}</p>
        <CapsuleBar label="七日运动分钟" points={days.map(day => ({ label: day.slice(5), value: activityTotals(data, day).minutes ?? 0 }))} formatValue={n => n ? n + ' 分钟' : '无记录'}/>
        <small>按日优先显示手动运动时长。只有训练日志时，显示训练时长。</small></>}
      {kind === 'period' && <><div className={s.periodWide}><PeriodDial days={period.days} cycle={period.length}/><div><small>预计下次</small><strong>{period.nextPredicted || '—'}</strong></div></div>
        <div className={s.cycleDays} aria-label="近期实际与预测经期">{cycleDays.map(day => {
          const type = cycleMap.get(day)?.type;
          return <span key={day} data-period={type} aria-label={day + (type === 'period' ? ' 实际经期' : type === 'predicted_period' ? ' 预计经期' : '')}>{Number(day.slice(-2))}</span>;
        })}</div><p>实心为实际记录，虚线为预测。预测不用于避孕或诊断。</p></>}
      {kind === 'medicine' && <><p>{medicinesDue(life, data, date).length} 项待确认</p><button className={s.textButton} onClick={onMedicine}>管理生活用药计划 <ChevronRight size={16}/></button></>}
      {kind === 'food' && <p>{records.filter(record => record.date === date).length} 餐已记</p>}
      {kind === 'feeling' && <p>可以选感受，也可以写下想记住的细节。</p>}
    </section>
    {kind === 'medicine' && !!medicine.length && <section className={s.card}><h2>用药计划</h2>{medicine.map(item => {
      const taken = lifeMedicineTaken(life, item, date);
      return <div className={s.listRow} key={item.id}><span>{item.title}<small>{item.remindAt || '未设提醒时间'}</small></span><button className={s.secondary} disabled={taken} onClick={() => add({ kind, date, itemId: item.id })}>{taken ? <><Check size={16}/>已记录</> : '确认服用'}</button></div>;
    })}</section>}
    {kind === 'activity' && xiaomi && <XiaomiWorkouts snapshot={xiaomi}/>}
    <section className={s.card}><h2>记录历史</h2>
      {kind === 'period' ? (periodRecords.length ? periodRecords.map(entry => <button className={s.historyRow} key={entry.id} onClick={() => add({ kind, period: entry })}>
        <div><b>{entry.startDate} 至 {entry.endDate || '进行中'}</b><small>{[entry.flow && '流量' + entry.flow, entry.symptoms].filter(Boolean).join(' · ') || '实际记录'}</small></div><ChevronRight size={16}/></button>)
        : <Empty>还没有经期记录</Empty>)
        : records.length ? records.map(entry => <button className={s.historyRow} key={entry.id} onClick={() => add({ kind, record: entry })}>
          {entry.kind === 'food' && entry.photo && <LivingAsset className={s.mealPhoto} id={entry.photo} alt="餐桌照片"/>}
          <div><small>{entry.date} · 手动记录</small><b>{recordSummary(entry)}</b>{entry.note && <small>{entry.note}</small>}</div><ChevronRight size={16}/></button>)
          : <Empty>还没有手动记录</Empty>}
    </section>
  </>;
}
