'use client';

import { useState } from 'react';
import { ArrowUpRight, BookOpen, Coffee, Flower2, Gift, Mail, Plus, Sprout } from 'lucide-react';
import { Sparkline } from '@/components/data-viz/charts';
import { lifeBalance, type LifeData, type LifeItem, type LifeLedger } from '@/lib/living-store';
import { formatIsoDate } from '@/lib/calendar-utils';
import { loadCharacters } from '@/lib/character-storage';
import { resolveUserIdentity } from '@/lib/settings-storage';
import { LivingAsset } from './living-bond';
import { Avatars, Empty, Line, LivingSheet, PageTitle, RecordActions, SectionTitle } from './living-editorial';
import s from './living-editorial.module.css';

type WishActions = {
  create:()=>void; edit:(item:LifeItem)=>void; remove:(item:LifeItem)=>void; preview:(id:string)=>void; link:(item:LifeItem)=>void;
  propose:()=>void; account:()=>void; decide:(item:LifeItem,accept:boolean)=>void; redeem:(item:LifeItem)=>void; goal:(item:LifeItem)=>void;
  world:()=>void; music:()=>void;
};
export function WishGarden({data,actions,busy,letter,onLetterClose,onRead}: {
  data:LifeData;actions:WishActions;busy:boolean;letter?:string;onLetterClose:()=>void;onRead:(item:LifeItem)=>void;
}) {
  const [owner,setOwner]=useState('all'),[opened,setOpened]=useState('');
  const items=data.items.filter(item=>item.kind==='wish');
  const active=items.filter(item=>item.status==='open'), pending=items.filter(item=>item.status==='pending'), done=items.filter(item=>item.status==='done');
  const selected=items.find(item=>item.id===letter);
  const balance=lifeBalance(data);
  const measure=(wish:LifeItem)=>{
    if(wish.condition==='task')return data.items.find(item=>item.id===wish.conditionTaskId&&item.kind==='task')?.status==='done'?100:0;
    if(wish.condition==='date')return wish.date<=formatIsoDate(new Date())?100:0;
    if(wish.condition==='none')return 100;
    return wish.points>0?Math.max(0,Math.min(100,balance/wish.points*100)):100;
  };
  return <div className={s.page}>
    <PageTitle title="心愿花园" detail="把想一起实现的事，种在这里。" aside={<button aria-label="新增共同心愿" onClick={actions.create}><Plus/></button>}/>
    <div className={s.garden}>
      {[{label:'正在生长',count:active.length,type:'grow'},{label:'等待确认',count:pending.length,type:'seed'},{label:'已经盛放',count:done.length,type:'bloom'}].map(({label,count,type})=><div key={label}>
        <div className={s.botanical} data-plant={type} data-has={count>0}>{type==='bloom'?<Flower2 size={49} strokeWidth={1}/>:<Sprout size={type==='grow'?42:29} strokeWidth={1}/>}</div>
        <strong>{count}</strong><small>{label}</small>
      </div>)}
    </div>
    <div className={s.split}><button onClick={actions.account}>共同账户 <ArrowUpRight size={14}/></button><button disabled={busy||!data.settings.characterId} onClick={actions.propose}>邀请TA提出心愿</button></div>
    <div className={s.tabs}>{[['all','全部'],['user','我的'],['character','他的'],['both','共同']].map(([id,name])=><button key={id} aria-pressed={owner===id} onClick={()=>setOwner(id)}>{name}</button>)}</div>
    {items.filter(item=>owner==='all'||(item.owner||'user')===owner).map(item=>{
      const pending=item.status==='pending', progress=measure(item);
      return <article key={item.id} id={'living-record-'+item.id} className={s.wishLetter} data-pending={pending}>
        <div className={s.split}><small>{item.owner==='character'?'来自角色':item.owner==='both'?'共同心愿':'我的心愿'}</small>{pending?<Mail size={16}/>:<Sprout size={17}/>}</div>
        {!pending&&item.cover&&<button className={s.figure} aria-label={'预览'+item.title} onClick={()=>actions.preview(item.cover!)}><LivingAsset id={item.cover}/></button>}
        <h3>{pending?'一封等待拆开的心愿信':item.title}</h3>
        {pending?<button className={s.letterOpen} onClick={()=>setOpened('sealed:'+item.id)}>打开来信</button>:<>
          {item.note&&<p className={s.prose}>{item.note}</p>}
          <div className={s.split}><small>{item.status==='done'?'已实现':item.status==='archived'?'已归档':item.status==='rejected'?'已拒绝':'正在生长'}</small><small>{item.condition==='task'?'共同事项':item.condition==='date'?'约定日期 · '+item.date:item.condition==='none'?'无条件':item.points+' 时光币'}</small></div>
          {item.status==='open'&&<Line value={progress} label={item.title+'积累进度'}/>}
          {item.status==='open'&&<button onClick={()=>actions.redeem(item)}>兑现心愿</button>}
          {item.status==='done'&&item.checks[0]&&<small>实现于 {item.checks[0]}</small>}
        </>}
        <details><summary>更多操作</summary><RecordActions item={item} actions={actions}/><div className={s.actions}><button onClick={()=>actions.goal(item)}>转为成长目标</button><button onClick={actions.world}>去世界赴约</button><button onClick={actions.music}>去音乐</button></div>{item.link&&<p>{item.link}</p>}</details>
      </article>;
    })}
    {!items.some(item=>owner==='all'||(item.owner||'user')===owner)&&<Empty>这里还没有心愿。</Empty>}
    {(opened||selected)&&(()=>{
      const item=items.find(i=>i.id===opened.split(':').at(-1))||selected;
      if(!item)return null;
      const unsealed=opened==='read:'+item.id;
      const close=()=>{setOpened('');onLetterClose();};
      return <LivingSheet title="来自角色的来信" onClose={close}>
        {unsealed?<div className={s.letterPaper}><h3>{item.title}</h3><p className={s.prose}>{item.note}</p><small>{item.points>0?item.points+' 时光币':'可共同确认'}</small><div className={s.actions}><button className={s.primary} onClick={()=>{actions.decide(item,true);close();}}>接受</button><button onClick={()=>{actions.decide(item,false);close();}}>拒绝</button></div></div>:
          <button className={s.envelope} onClick={()=>{setOpened('read:'+item.id);onRead(item);}} aria-label="拆开信封"><span><Sprout size={22} strokeWidth={1.3}/></span><small>拆开信封</small></button>}
      </LivingSheet>;
    })()}
  </div>;
}

const fmt=(n:number)=>n.toLocaleString('zh-CN');
const sourceName=(entry:LifeLedger)=>entry.id.startsWith('session:')?'共度此刻':entry.id.startsWith('focus:')?'专注陪伴':'其他收入';
export function JointAccount({data,settle,focus,open}: {
 data:LifeData;settle:(id:string)=>void;focus:{id:string;title:string;seconds:number}[];open:(entry:LifeLedger)=>void;
}) {
  const [period,setPeriod]=useState<'month'|'all'>('month');
  const now=new Date(), month=formatIsoDate(now).slice(0,7);
  const all=[...data.ledger].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const thisMonth=(entry:LifeLedger)=>formatIsoDate(new Date(entry.at)).startsWith(month);
  const list=period==='all'?all:all.filter(thisMonth);
  const groups=['共度此刻','专注陪伴','其他收入'].map(label=>({label,value:list.filter(row=>row.amount>0&&sourceName(row)===label).reduce((n,row)=>n+row.amount,0)}));
  const total=groups.reduce((sum,g)=>sum+g.value,0), expense=list.reduce((sum,row)=>sum+Math.min(0,row.amount),0);
  let current=0;
  const history=all.map(entry=>({label:new Date(entry.at).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'}),value:current+=entry.amount})).slice(-30);
  const role=loadCharacters().find(character=>character.id===data.settings.characterId), user=resolveUserIdentity(role?.id);
  const colors=['#7da691','#b4c8a7','#c5ae85'];
  let offset=0;
  return <div className={s.page}>
    <PageTitle title="共同账户"/>
    <section className={s.accountCard}><small>JOINT ACCOUNT</small><p>可用余额 · 时光币</p><strong>{fmt(lifeBalance(data))}</strong>
      {history.length>1?<><Sparkline points={history} label="最近流水后的实际余额" area/><small>最近 {history.length} 笔流水后的余额</small></>:<p className={s.accountEmpty}>累计两笔流水后显示余额变化。</p>}
      <div className={s.split}><Avatars data={data}/><span>{user?.name||'我'} · {role?.name||'伴侣'}</span></div>
    </section>
    <div className={s.split}><SectionTitle>账户流水</SectionTitle><div className={s.tabs}><button aria-pressed={period==='month'} onClick={()=>setPeriod('month')}>本月</button><button aria-pressed={period==='all'} onClick={()=>setPeriod('all')}>全部</button></div></div>
    <div className={s.accountTotals}><div><small>{period==='month'?'本月':'累计'}收入</small><strong>+{fmt(total)}</strong></div><div><small>{period==='month'?'本月':'累计'}支出</small><strong>{fmt(expense)}</strong></div></div>
    <div className={s.paper}><SectionTitle>收入构成</SectionTitle>{total>0?<div className={s.healthSplit}>
      <svg viewBox="0 0 100 100" role="img" aria-label={groups.map(g=>g.label+' '+g.value).join('，')}><circle cx="50" cy="50" r="38" fill="none" stroke="var(--line)" strokeWidth="11"/>{groups.map((group,index)=>{
        const portion=group.value/total*100, position=offset;offset+=portion;
        return portion>0&&<circle key={group.label} cx="50" cy="50" r="38" fill="none" stroke={colors[index]} strokeWidth="11" pathLength="100" strokeDasharray={portion+' 100'} strokeDashoffset={-position} transform="rotate(-90 50 50)"/>;
      })}<text x="50" y="54" textAnchor="middle" fill="currentColor" fontSize="12">{fmt(total)}</text></svg>
      <div>{groups.map((group,index)=><div key={group.label} className={s.split}><small style={{borderLeft:'3px solid '+colors[index],paddingLeft:5}}>{group.label}</small><span>{fmt(group.value)}</span></div>)}</div>
    </div>:<Empty>这一段时间暂无收入。</Empty>}</div>
    <div className={s.paper}>{[...list].reverse().map(entry=>{
      const Icon=entry.amount<0?Gift:entry.id.startsWith('focus:')?BookOpen:Coffee;
      return <button className={s.ledger} key={entry.id} onClick={()=>open(entry)}><Icon size={19}/><span><b>{entry.reason}</b><small>{new Date(entry.at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})}</small></span><em data-spend={entry.amount<0}>{entry.amount>0?'+':''}{fmt(entry.amount)}</em></button>;
    })}{!list.length&&<Empty>暂无流水。</Empty>}</div>
    <details className={s.paper}><summary>关联专注记录</summary><p>仅结算已完成且不与日常陪伴重叠的记录。</p>{focus.map(record=><div className={s.split} key={record.id}><span>{record.title} · {Math.floor(record.seconds/60)} 分钟</span><button disabled={all.some(row=>row.id==='focus:'+record.id)} onClick={()=>settle(record.id)}>{all.some(row=>row.id==='focus:'+record.id)?'已结算':'结算到共同账户'}</button></div>)}</details>
    <small>时光币是生活内的共同积分。</small>
  </div>;
}
