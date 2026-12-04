'use client';
import { lifeMedicineTaken } from '@/lib/living-store';

import { useEffect, useState } from 'react';
import { CalendarHeart, ChevronLeft, ChevronRight, CircleDot, Moon, Pill, Plus, Sparkles } from 'lucide-react';
import { MultiRing } from '@/components/data-viz/charts';
import { lifeDue, lifeId, livingGoalProgress, type LifeData, type LifeItem } from '@/lib/living-store';
import { formatIsoDate } from '@/lib/calendar-utils';
import { livingDateRange } from '@/lib/living-insights';
import { livingCalendarEvents } from '@/lib/living-calendar';
import { livingFocusRecords } from '@/lib/living-focus';
import { lifeAI } from '@/lib/living-engine';
import { buildMenstrualDayMap, getMenstrualSummary, loadMenstrualConfig, loadMenstrualRecords } from '@/lib/menstrual-storage';
import { hasHealthPermission, openHealthSettings, readSleep, refreshHealth, supportsHealth } from '@/lib/perception/bridge';
import { Empty, Line, LivingSheet, PageTitle, SectionTitle } from './living-editorial';
import s from './living-editorial.module.css';

type PlanStage = { id: string; title: string; reason: string; date: string; tasks: string[] };
type Plan = { id: string; goalId?: string; title: string; date: string; stages: PlanStage[] };
type DraftInputs = { title: string; date: string; weekly: string; context: string[] };

function readPlan(raw: string, draft: DraftInputs, existing?: LifeItem): Plan {
  const value: unknown = JSON.parse(raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g,''));
  if (!Array.isArray(value)) throw Error('没有收到有效的规划，现有目标未改动');
  const stages = value.slice(0,8).flatMap(entry=>{
    if (!entry || typeof entry.title!=='string' || !entry.title.trim() || !Array.isArray(entry.tasks)) return [];
    const tasks=entry.tasks.filter((task:unknown):task is string=>typeof task==='string'&&!!task.trim()).slice(0,12).map((task:string)=>task.trim().slice(0,120));
    if(!tasks.length)return [];
    const date=typeof entry.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(entry.date)&&entry.date<=draft.date ? entry.date : draft.date;
    return [{id:lifeId(),title:entry.title.trim().slice(0,80),reason:typeof entry.reason==='string'?entry.reason.slice(0,300):'',date,tasks}];
  });
  if (!stages.length) throw Error('规划没有可用的阶段，请重试');
  return {id:lifeId(),goalId:existing?.id,title:draft.title,date:draft.date,stages};
}

export function GrowthPage({data,date,targetId,edit,create,remove,savePlan,openRecord}: {
  data:LifeData; date:string; targetId?:string;edit:(item:LifeItem)=>void;create:()=>void;remove:(id:string)=>void;
  savePlan:(plan:Plan)=>void;openRecord:(item:LifeItem)=>void;
}) {
  const goals=data.items.filter(item=>item.kind==='goal'&&!item.parentId).concat(data.items.filter(item=>item.kind==='goal'&&item.parentId&&!data.items.some(parent=>parent.id===item.parentId)));
  const [selected,setSelected]=useState(''), [planning,setPlanning]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[plan,setPlan]=useState<Plan>();
  useEffect(()=>{
    let id=targetId;
    const visited=new Set<string>();
    while(id&&!visited.has(id)){
      visited.add(id);
      const root=goals.find(item=>item.id===id);
      if(root){setSelected(root.id);return;}
      id=data.items.find(item=>item.id===id)?.parentId;
    }
  },[targetId,data.items]);
  const goal=goals.find(item=>item.id===selected)||goals[0];
  const index=goal?goals.indexOf(goal):0, percent=goal?livingGoalProgress(data,goal.id):0;
  const [draft,setDraft]=useState<DraftInputs>({title:'',date,weekly:'3–6 小时',context:[]});
  const stages=goal?data.items.filter(item=>item.parentId===goal.id):[];
  const generate=async()=>{
    if(!data.settings.characterId){setError('请先在生活设置选择默认角色。');return;}
    if(!draft.title.trim()){setError('请填写想实现的目标。');return;}
    setBusy(true);setError('');
    try{
      const context={
        ...(draft.context.includes('tasks')&&{tasks:data.items.filter(i=>['task','goal'].includes(i.kind)&&i.status==='open').slice(0,30).map(i=>({title:i.title,date:i.date}))}),
        ...(draft.context.includes('calendar')&&{calendar:livingDateRange(draft.date,7).flatMap(day=>livingCalendarEvents(data,day).filter(e=>e.kind==='calendar').map(e=>({day,title:e.title}))).slice(0,25)}),
        ...(draft.context.includes('focus')&&{focus:livingFocusRecords().filter(r=>r.end).sort((a,b)=>b.end-a.end).slice(0,8).map(r=>({title:r.title,minutes:Math.floor(r.seconds/60)}))}),
      };
      const source=goal&&draft.title.trim()===goal.title?goal:undefined;
      const response=await lifeAI(data.settings.characterId,'为用户规划可执行的阶段，尊重每周投入和截止日期。只返回 JSON 数组 [{ "title": "阶段", "reason": "安排理由", "date": "YYYY-MM-DD", "tasks": ["可勾选的事项"] }]。'+JSON.stringify({...draft,context}));
      setPlan(readPlan(response,{...draft,title:draft.title.trim()},source));
    }catch(e){setError(e instanceof Error?e.message:'规划生成失败，可以重试');}finally{setBusy(false);}
  };
  const shift=(delta:number)=>setSelected(goals[(index+delta+goals.length)%goals.length]?.id||'');
  return <div className={s.page}>
    <PageTitle title="向心" detail="平静的湖面，射击成绩永远是十环。" aside={<button aria-label="新增目标" onClick={create}><Plus/></button>}/>
    {goal ? <>
      <div className={s.ripple}>
        <svg viewBox="0 0 280 280" aria-hidden="true"><g fill="none">{[42,58,75,94,112,131].map((r,i)=><circle key={r} cx="140" cy="140" r={r} stroke="currentColor" opacity={.33-i*.027}/>)}
          <circle cx="140" cy="140" r="86" stroke="currentColor" opacity=".2" strokeWidth="5"/>
          <circle cx="140" cy="140" r="86" pathLength="100" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray={percent+' 100'} transform="rotate(-90 140 140)"/>
        </g></svg><div><strong>{percent}%</strong><small>当前完成进度</small></div>
      </div>
      <div className={s.goalSwitch}><button aria-label="上一个目标" onClick={()=>shift(-1)} disabled={goals.length<2}><ChevronLeft size={18}/></button><div><h3>{goal.title}</h3><small>{index+1} / {goals.length} · {goal.date}</small></div><button aria-label="下一个目标" onClick={()=>shift(1)} disabled={goals.length<2}><ChevronRight size={18}/></button></div>
      <SectionTitle aside="YOUR PATH">向中心靠近</SectionTitle>
      {stages.length?stages.map((item,i)=>{
        const progress=item.kind==='goal'?livingGoalProgress(data,item.id):item.status==='done'?100:0;
        return <div className={s.stage} key={item.id}><span>{String(i+1).padStart(2,'0')}</span><div><button onClick={()=>edit(item)}>{item.title}</button><Line value={progress} label={item.title+'完成进度'}/>{item.kind==='goal'&&data.items.some(task=>task.parentId===item.id) && <details><summary>查看阶段事项</summary>{data.items.filter(task=>task.parentId===item.id).map(task=><button key={task.id} onClick={()=>edit(task)}>{task.status==='done'?'✓ ':''}{task.title}</button>)}</details>}</div><small>{progress}%</small></div>;
      }):<Empty>还没有阶段或关联事项。</Empty>}
      {goal.note && <p className={s.prose}>{goal.note}</p>}{goal.review&&<details><summary>目标复盘</summary><p className={s.prose}>{goal.review}</p></details>}
      <small>关联子任务按末级事项等权计算。进度记录完成情况。</small>
      <div className={s.actions}><button onClick={()=>edit(goal)}>编辑目标</button><button onClick={()=>edit({kind:'goal',parentId:goal.id,date:goal.date,status:'open',title:'',note:'',points:0} as LifeItem)}>添加阶段</button>{goal.reference&&<button onClick={()=>openRecord(goal)}>关联记录</button>}<button onClick={()=>remove(goal.id)}>删除目标</button></div>
    </>:<Empty>先添加一个想实现的目标。</Empty>}
    <div className={s.period}><SectionTitle aside={<Sparkles size={16}/>}>一起规划</SectionTitle><button className={s.primary} onClick={()=>{setDraft({title:goal?.title||'',date:goal?.date||date,weekly:'3–6 小时',context:[]});setPlanning(true);setPlan(undefined);setError('');}}>一起制定计划</button></div>
    {planning&&<LivingSheet title="一起制定计划" onClose={()=>{if(!busy)setPlanning(false);}}>
      {!plan ? <>
        <label>我想实现的目标<input value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <label>希望完成的日期<input type="date" value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label>
        <label>每周可投入时间<select value={draft.weekly} onChange={e=>setDraft({...draft,weekly:e.target.value})}>{['1–3 小时','3–6 小时','6 小时以上'].map(item=><option key={item}>{item}</option>)}</select></label>
        <fieldset><legend>规划时可参考</legend>{[['tasks','现有目标与待办'],['calendar','期限前一周的日历安排'],['focus','近期专注记录']].map(([id,label])=><label key={id}><input type="checkbox" checked={draft.context.includes(id)} onChange={e=>setDraft({...draft,context:e.target.checked?[...draft.context,id]:draft.context.filter(item=>item!==id)})}/>{label}</label>)}</fieldset>
        <button className={s.primary} disabled={busy||!draft.date} onClick={()=>void generate()}>{busy?'正在生成计划…':'生成计划草稿'}</button>
      </>:<>
        <p>{plan.title} · {plan.date}</p>
        {plan.stages.map(stage=><section key={stage.id} className={s.paper}><label>阶段名称<input value={stage.title} onChange={e=>setPlan({...plan,stages:plan.stages.map(item=>item.id===stage.id?{...stage,title:e.target.value}:item)})}/></label><small>{stage.date} · {stage.reason}</small><label>事项，每行一条<textarea value={stage.tasks.join('\n')} onChange={e=>setPlan({...plan,stages:plan.stages.map(item=>item.id===stage.id?{...stage,tasks:e.target.value.split('\n')}:item)})}/></label></section>)}
        <button className={s.primary} onClick={()=>{try{savePlan(plan);setPlanning(false);setPlan(undefined);}catch(e){setError(String(e));}}}>确认写入计划</button>
        <button onClick={()=>setPlan(undefined)}>返回调整</button>
      </>}{error&&<p role="alert">{error}</p>}
    </LivingSheet>}
  </div>;
}

export function HealthBrief({data,date,toggle,start,finish,onMedicine,onConfig}: {
  data:LifeData;date:string;toggle:(item:LifeItem)=>void;start:()=>void;finish:()=>void;onMedicine:()=>void;onConfig:(enabled:boolean)=>void;
}) {
  const [sleep,setSleep]=useState<ReturnType<typeof readSleep>>(null),[authorized,setAuthorized]=useState(false),[canSleep,setCanSleep]=useState(false);
  useEffect(()=>{
    const refresh=()=>{setCanSleep(supportsHealth());const granted=hasHealthPermission();setAuthorized(granted);setSleep(granted?readSleep():null);};
    if(supportsHealth()&&hasHealthPermission())refreshHealth();
    refresh();window.addEventListener('focus',refresh);const timer=window.setTimeout(refresh,1400);
    return()=>{window.removeEventListener('focus',refresh);window.clearTimeout(timer);};
  },[]);
  const records=loadMenstrualRecords(),config=loadMenstrualConfig(),summary=getMenstrualSummary(records,config,date);
  const startDate=config.currentPeriodStartDate||summary.latest?.startDate;
  const delta=(a:string,b:string)=>Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000);
  const day=startDate&&startDate<=date?delta(date,startDate)+1:null;
  const ringStart=startDate&&startDate<=date?startDate:date;
  const end=new Date(ringStart+'T12:00:00');end.setDate(end.getDate()+config.cycleLength-1);
  const days=livingDateRange(formatIsoDate(end),config.cycleLength);
  const cycle=buildMenstrualDayMap(ringStart,formatIsoDate(end),records,config);
  const medicines=data.items.filter(item=>item.kind==='medicine'&&lifeDue(item,date));
  const completed=medicines.filter(item=>lifeMedicineTaken(data, item, date)).length;
  const remainder=summary.nextPredicted?delta(summary.nextPredicted,date):null;
  const sleepToday=sleep&&formatIsoDate(new Date(sleep.endAt))===date?sleep:null;
  return <div className={s.page}>
    <PageTitle title="身体的节律" detail={new Date(date+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric'})+' · 身体记录'}/>
    <section className={s.period}><SectionTitle aside={medicines.length?completed+' / '+medicines.length:undefined}>今日健康事项</SectionTitle>
      <div className={s.healthSplit}><MultiRing label="用药确认记录" rings={[{label:'已确认',value:medicines.length?completed/medicines.length*100:0}]}>{medicines.length?Math.round(completed/medicines.length*100)+'%':'—'}</MultiRing>
        <div><b>用药记录</b><p>{medicines.length?completed+' 项已确认 · '+(medicines.length-completed)+' 项待确认':'这一天没有用药提醒'}</p></div>
      </div>
    </section>
    <section className={s.cycle}><SectionTitle aside={day?'周期第 '+day+' 天':undefined}><CalendarHeart size={16}/> 生理周期</SectionTitle>
      <div className={s.cycleBody}><div><small>预计下次月经</small><strong>{remainder!==null&&remainder>=0?remainder:'—'}</strong> {remainder!==null&&remainder>=0?'天后':''}</div>
      <svg viewBox="0 0 120 120" role="img" aria-label="周期记录与预测标记">
        {days.map((key,i)=>{const angle=i/days.length*2*Math.PI-Math.PI/2;return <circle key={key} cx={60+Math.cos(angle)*45} cy={60+Math.sin(angle)*45} r={key===date?4.2:3.2} data-cycle={cycle.get(key)?.type||'none'}/>;})}
        <text x="60" y="65" textAnchor="middle" fill="currentColor">{day??'—'}</text>
      </svg></div>
      <div className={s.cycleLegend}><span data-cycle="period">实际经期</span><span data-cycle="predicted_period">预测经期</span><span data-cycle="ovulation">预测排卵</span></div>
      <label><input type="checkbox" checked={config.enabled} onChange={e=>onConfig(e.target.checked)}/>显示经期预测</label>
      <div className={s.actions}><button onClick={start}>记录经期开始</button><button onClick={finish}>经期结束</button></div>
      <small>预测仅为估算，不用于医疗判断或避孕。</small>
    </section>
    <section className={s.paper}><SectionTitle aside={<Moon size={16}/>}>睡眠</SectionTitle>
      {sleepToday?<><strong>{(sleepToday.minutes/60).toLocaleString('zh-CN',{maximumFractionDigits:1})} 小时</strong><p>Health Connect · 最近一次睡眠</p></>:<Empty>{!canSleep?'当前设备未提供睡眠数据。':authorized?'这一天没有可用的睡眠记录。':'尚未授权读取睡眠。'}</Empty>}
      {canSleep&&<button onClick={()=>{openHealthSettings();}}>查看设备健康设置</button>}
    </section>
    <section className={s.paper}><SectionTitle aside={<button aria-label="打开用药计划" onClick={onMedicine}><Pill size={18}/></button>}>用药提醒</SectionTitle>
      {medicines.map(item=>{const checked=lifeMedicineTaken(data, item, date);return <div key={item.id} className={s.medicine}><div><b>{item.title}</b><small>{item.remindAt||'未设时间'} · {item.repeat==='daily'?'每日':item.repeat==='weekly'?'每周':'单次'}</small></div><button aria-pressed={checked} disabled={data.health?.records.some(r=>r.kind==='medicine'&&r.itemId===item.id&&r.date===date)} onClick={()=>toggle(item)}>{checked?(data.health?.records.some(r=>r.kind==='medicine'&&r.itemId===item.id&&r.date===date)?'已在运动健康记录':'撤销确认'):'确认记录'}</button></div>;})}
      {!medicines.length&&<Empty>这一天暂无用药计划。</Empty>}
      {medicines.length>0&&<div className={s.medWeek}><small>近七日确认记录</small>{livingDateRange(date,7).map(key=><i key={key} title={key} aria-label={key} data-filled={medicines.some(item=>lifeMedicineTaken(data, item, key))}/>)}</div>}
      <small>确认只更新提醒记录。</small>
    </section>
    <details className={s.paper}><summary>周期历史</summary>{records.map(record=><p key={record.id}><CircleDot size={13}/> {record.startDate} — {record.endDate}</p>)}{!records.length&&<Empty>尚未记录生理周期。</Empty>}</details>
  </div>;
}
