'use client';

import { useState, type FormEvent } from 'react';
import { ChevronRight, Plus, Utensils } from 'lucide-react';
import { LivingAsset } from '@/components/living/living-bond';
import { changeHealth, healthNumber } from '@/lib/health-store';
import type { HealthData, HealthRecord, NutritionKey, NutritionTargets } from '@/lib/health-types';
import { today } from '@/lib/living-store';
import { Empty, Progress, Sheet } from './health-ui';
import type { RecordDraft } from './health-records';
import s from './health.module.css';

export const macros = [
  ['protein', '蛋白质'],
  ['carbs', '碳水'],
  ['fat', '脂肪'],
] as const;
const measures = [['calories', '每日热量', 'kcal'], ...macros.map(([key, label]) => [key, label, 'g'] as const)] as const;
const display = (amount: number) => amount.toLocaleString('zh-CN', { maximumFractionDigits: 1 });

export function NutritionPage({ date, data, selectDate, add }: {
  date: string; data: HealthData; selectDate: (date: string) => void; add: (draft: RecordDraft) => void;
}) {
  const [showGoals, setShowGoals] = useState(false);
  const meals = data.records.filter((entry): entry is Extract<HealthRecord, { kind: 'food' }> => entry.kind === 'food' && entry.date === date)
    .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.updatedAt.localeCompare(b.updatedAt));
  const total = (key: NutritionKey) => {
    const values = meals.flatMap(meal => typeof meal[key] === 'number' ? [meal[key]!] : []);
    return { value: values.length ? values.reduce((sum, n) => sum + n, 0) : undefined, incomplete: values.length > 0 && values.length < meals.length };
  };
  const energy = total('calories'), targets = data.settings.nutrition ?? {};
  const percentage = targets.calories && energy.value !== undefined ? Math.round(energy.value / targets.calories * 100) : undefined;
  const formattedDate = new Date(date + 'T12:00:00').toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
  return <>
    <div className={s.nutritionDate}><p>{formattedDate} · 每日营养记录</p><label><input type="date" aria-label="查看饮食日期" max={today()} value={date} onChange={event => { if (event.target.value) selectDate(event.target.value); }}/></label></div>
    <section className={`${s.card} ${s.energyCard}`} data-tone="amber">
      <div className={s.between}><h2>每日能量</h2><button className={s.textButton} onClick={() => setShowGoals(true)}>参考目标 <ChevronRight size={15}/></button></div>
      <div className={s.energyGauge}>
        <svg viewBox="0 0 240 190" aria-hidden="true"><path d="M 35,165 A 102,102 0 1 1 205,165" pathLength={100} className={s.energyTrack}/>
          {percentage !== undefined && percentage > 0 && <path d="M 35,165 A 102,102 0 1 1 205,165" pathLength={100} strokeDasharray={`${Math.min(percentage, 100)} 100`} className={s.energyFill}/>}</svg>
        <div><span>{date === today() ? '今日已记录' : '当日已记录'}</span><strong>{energy.value === undefined ? '—' : display(energy.value)}</strong>
          <small>kcal{targets.calories ? ' / ' + display(targets.calories) + ' kcal' : ''}</small></div>
      </div>
      <p className={s.energyNote}>{energy.value === undefined ? '还没有热量记录' : percentage === undefined ? (energy.incomplete ? '部分餐次未填写热量' : '当日已填写的热量合计') : `参考目标 ${percentage}%${energy.incomplete ? ' · 部分餐次未填写' : ''}`}</p>
      <div className={s.macroGrid}>{macros.map(([key, label]) => {
        const quantity = total(key), target = targets[key];
        return <div key={key} data-macro={key}>
          <small>{label}</small><b>{quantity.value === undefined ? '—' : display(quantity.value) + 'g'}</b>
          {target && quantity.value !== undefined ? <Progress count={quantity.value} total={target} label={label + '参考目标进度'}/> : <span className={s.macroTrack} aria-hidden="true"/>}
          {(target || quantity.incomplete) && <small>{[target && `参考 ${display(target)}g`, quantity.incomplete && '部分已填'].filter(Boolean).join(' · ')}</small>}
        </div>;
      })}</div>
    </section>
    <div className={s.between}><h2>{date === today() ? '今日餐桌' : '当日餐桌'}</h2><button className={s.icon} aria-label="新增饮食记录" onClick={() => add({ kind: 'food', date })}><Plus size={23}/></button></div>
    <section className={s.mealJournal} aria-label="饮食餐次">
      {meals.length ? meals.map(meal => <button className={s.mealRow} key={meal.id} onClick={() => add({ kind: 'food', record: meal })}>
        <span className={s.mealTile}><Utensils size={23} aria-hidden="true"/><LivingAsset id={meal.photo} alt="餐点照片"/></span>
        <span><small>{meal.time || '时间未填写'}</small><b>{meal.meal}</b><span>{meal.note}</span>
          {macros.some(([key]) => meal[key] !== undefined) && <small>{macros.flatMap(([key, label]) => meal[key] === undefined ? [] : [`${label} ${display(meal[key]!)}g`]).join(' · ')}</small>}
        </span>
        <small>{meal.calories === undefined ? '—' : display(meal.calories) + ' kcal'}</small>
      </button>) : <Empty>还没有餐桌记录。点加号记一餐。</Empty>}
    </section>
    {showGoals && <NutritionGoalSheet targets={targets} close={() => setShowGoals(false)}/>}
  </>;
}

function NutritionGoalSheet({ targets, close }: { targets: NutritionTargets; close: () => void }) {
  const [error, setError] = useState('');
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const nutrition: NutritionTargets = {};
      for (const [key] of measures) {
        const amount = healthNumber(form.get(key), 0.1, key === 'calories' ? 20000 : 5000, false, false);
        if (amount !== undefined) nutrition[key] = amount;
      }
      changeHealth(data => { data.settings.nutrition = nutrition; });
      close();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return <Sheet title="每日参考目标" onClose={close}><form className={s.form} onSubmit={save}>
    <p>目标可以留空。每天始终显示你已填写的摄入量。</p>
    {measures.map(([key, label, unit]) => <label key={key}>{label}（{unit}）<input name={key} type="number" min={0.1} max={key === 'calories' ? 20000 : 5000} step="0.1" defaultValue={targets[key]}/></label>)}
    {error && <p className={s.error} role="alert">{error}</p>}
    <div className={s.stickySave}><button className={s.primary}>保存参考目标</button></div>
  </form></Sheet>;
}
