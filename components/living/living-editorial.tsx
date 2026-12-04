'use client';

import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bookmark, CalendarDays, Check, ChevronLeft, ChevronRight, Gift, Plane, Plus, SlidersHorizontal, Stamp, UserRound } from 'lucide-react';
import { CapsuleBar, MultiRing, SegmentedProgress } from '@/components/data-viz/charts';
import { loadCharacters } from '@/lib/character-storage';
import { resolveUserIdentity } from '@/lib/settings-storage';
import { livingAnniversaries, livingTogetherDays, lifeDue, today, type LifeData, type LifeItem, type LifeSession } from '@/lib/living-store';
import { livingDateRange, livingSessionDays, livingTaskDone, livingTasksOn } from '@/lib/living-insights';
import { formatIsoDate } from '@/lib/calendar-utils';
import { LivingAsset, livingDisplay } from './living-bond';
import s from './living-editorial.module.css';

export function PageTitle({ title, detail, aside }: { title: string; detail?: ReactNode; aside?: ReactNode }) {
  return <div className={s.title}><div><h2>{title}<span aria-hidden="true">.</span></h2>{detail && <p>{detail}</p>}</div>{aside}</div>;
}
export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return <div className={s.sectionTitle}><h3>{children}</h3>{aside}</div>;
}
export function Empty({ children }: { children: ReactNode }) { return <p className={s.empty}>{children}</p>; }
export function Line({ value, label }: { value: number; label: string }) {
  const percent = Math.round(Math.max(0, Math.min(100, value)));
  return <div className={s.line} role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><i style={{width: percent + '%'}}/></div>;
}
export function Avatars({ data }: { data: LifeData }) {
  const display = livingDisplay(data);
  const role = loadCharacters().find(role => role.id === data.settings.characterId);
  const user = resolveUserIdentity(role?.id);
  return <div className={s.avatars}>{[display.userAvatar || user?.avatarUrl, display.roleAvatar || role?.avatar].map((asset, index) => <span key={index}><LivingAsset id={asset}/><UserRound size={16} strokeWidth={1.6}/></span>)}</div>;
}

type ItemActions = {
  edit: (item: LifeItem) => void; create: () => void; remove: (item: LifeItem) => void;
  preview: (asset: string) => void; link: (item: LifeItem) => void;
};
export function RecordActions({ item, actions }: { item: LifeItem; actions: ItemActions }) {
  return <div className={s.actions}>
    <button onClick={() => actions.edit(item)}>编辑</button>
    {item.reference && <button onClick={() => actions.link(item)}>关联记录 <ArrowUpRight size={13}/></button>}
    <button className={s.quiet} aria-label={'删除'+item.title} onClick={() => actions.remove(item)}>删除</button>
  </div>;
}
const dateText = (value: string) => value ? new Date(value+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric'}) : '—';
const searchRecords = (items: LifeItem[], query: string) => items.filter(item => [item.title,item.note,item.from,item.to,item.tags].some(value => value?.toLowerCase().includes(query.trim().toLowerCase())));
export function Journey({ data, actions, log }: { data: LifeData; actions: ItemActions; log: (item: LifeItem) => void }) {
  const [opened, setOpened] = useState<string>();
  const future = livingAnniversaries(data), display = livingDisplay(data);
  const principal = future.find(entry => display.anniversaryIds.includes(entry.item.id)) ?? future[0];
  const together = livingTogetherDays(data.settings.since);
  const past = data.items.filter(item => item.kind === 'anniversary' && !future.some(entry => entry.item.id === item.id));
  const detail = (item: LifeItem) => <div className={s.ticketDetail}>
    {item.cover && <button className={s.figure} aria-label={'预览'+item.title} onClick={()=>actions.preview(item.cover!)}><LivingAsset id={item.cover}/></button>}
    {item.note && <p className={s.prose}>{item.note}</p>}
    {item.link && <p className={s.prose}>{item.link}</p>}
    {data.items.filter(entry=>entry.kind==='space' && entry.parentId===item.id).sort((a,b)=>b.date.localeCompare(a.date)).map(entry=><button key={entry.id} onClick={()=>actions.edit(entry)}>{entry.date} · {entry.title}</button>)}
    <RecordActions item={item} actions={actions}/><button onClick={()=>log(item)}>记录这次纪念</button>
  </div>;
  return <div className={s.page}>
    <PageTitle title="纪念日" detail="时间有迹，爱有归期。" aside={<button aria-label="新增纪念日" onClick={actions.create}><Plus/></button>}/>
    {principal ? <article className={s.ticket} id={'living-record-'+principal.item.id}>
      <div className={s.ticketLabel}><span>OUR JOURNEY</span><Plane size={18}/></div>
      <div className={s.ticketPeople}><Avatars data={data}/><div><small>已经相伴</small><strong>{together ?? '—'}</strong> <span>天</span></div></div>
      <div className={s.route}><div><small>{principal.start === data.settings.since ? '相遇' : '旅程起点'}</small><b>{dateText(principal.start)}</b><span>{principal.start?.slice(0,4)}</span></div><Plane size={22}/><div><small>{principal.item.title}</small><b>{dateText(principal.date)}</b><span>{principal.date.slice(0,4)}</span></div></div>
      <Line value={principal.progress} label="旅程进度"/><div className={s.split}><small>旅程进度 {principal.progress}%</small><span>{principal.days ? '还有 '+principal.days+' 天' : '今天抵达'}</span></div>
      <button className={s.tear} aria-expanded={opened===principal.item.id} onClick={()=>setOpened(opened===principal.item.id?undefined:principal.item.id)}><span>双人旅程 <ChevronRight size={14}/></span><i className={s.barcode} aria-hidden="true"/></button>
      {opened===principal.item.id && detail(principal.item)}
    </article> : <Empty>还没有即将到来的纪念日。</Empty>}
    {future.some(entry=>entry!==principal) && <SectionTitle aside="UPCOMING">即将到站</SectionTitle>}
    {future.filter(entry=>entry!==principal).map(({item,date,days,progress})=><article className={s.stub} key={item.id} id={'living-record-'+item.id}>
      <button aria-expanded={opened===item.id} onClick={()=>setOpened(opened===item.id?undefined:item.id)}><span><small>{dateText(date)}</small><b>{item.title}</b></span><span><strong>{days || '今天'}</strong>{days>0 && <small>天后</small>}</span></button><Line value={progress} label={item.title+'进度'}/>
      {opened===item.id && detail(item)}
    </article>)}
    {past.length>0 && <SectionTitle aside="PAST JOURNEYS">走过的日子</SectionTitle>}
    {past.map(item=><article className={s.past} key={item.id} id={'living-record-'+item.id}><button aria-expanded={opened===item.id} onClick={()=>setOpened(opened===item.id?undefined:item.id)}><Stamp size={21}/><span><b>{item.title}</b><small>{item.date} · {item.status==='archived'?'已归档':'已抵达'}</small></span><ChevronRight size={16}/></button>{opened===item.id && detail(item)}</article>)}
  </div>;
}

export function GiftGallery({ items, actions, feature }: { items: LifeItem[]; actions: ItemActions; feature: (item: LifeItem) => void }) {
  const [direction,setDirection] = useState('all'), [kind,setKind] = useState(''), [sort,setSort] = useState('new'), [query,setQuery] = useState('');
  const [filter,setFilter] = useState(false), [selected,setSelected] = useState<LifeItem>();
  const ordered = searchRecords(items,query).filter(item=>(direction==='all'||item.owner===direction)&&(!kind||(item.giftType||'real')===kind)).sort((a,b)=>sort==='new'?b.date.localeCompare(a.date):a.date.localeCompare(b.date));
  const lead = ordered.find(item=>item.featured) ?? ordered.find(item=>item.cover) ?? ordered[0];
  const tile = (item: LifeItem, index: number) => <article id={'living-record-'+item.id} key={item.id} className={item===lead?s.feature:s.exhibit}>
    <button className={s.figure} aria-label={'查看礼物 '+item.title} onClick={()=>setSelected(item)}>
      {item.cover ? <LivingAsset id={item.cover} alt={item.title}/> : <span className={s.blankFigure}><Gift size={28} strokeWidth={1}/></span>}
    </button>
    <button className={s.caption} onClick={()=>setSelected(item)}><small>NO. {String(index+1).padStart(3,'0')}{item===lead?' / 精选':''}</small><b>{item.title}</b><span>{[item.from || (item.owner==='character'?'角色赠予':item.owner==='user'?'我赠予':''),dateText(item.date)].filter(Boolean).join(' · ')}</span></button>
  </article>;
  return <div className={s.page}>
    <PageTitle title="礼物馆" detail="每一份心意，都有自己的故事。" aside={<button aria-label="新增礼物" onClick={actions.create}><Plus/></button>}/>
    <div className={s.filterRow}><div className={s.tabs}>{[['all','全部'],['character','他赠予我'],['user','我赠予他'],['both','共同']].map(([id,label])=><button key={id} aria-pressed={direction===id} onClick={()=>setDirection(id)}>{label}</button>)}</div><button aria-label="筛选礼物" onClick={()=>setFilter(true)}><SlidersHorizontal size={18}/></button></div>
    {lead ? <>{tile(lead,0)}<div className={s.exhibits}>{ordered.filter(item=>item!==lead).map((item,index)=>tile(item,index+1))}</div></> : <Empty>{items.length?'没有符合筛选的藏品。':'还没有藏品。可以从一张照片或一个故事开始。'}</Empty>}
    {filter && <LivingSheet title="筛选藏品" onClose={()=>setFilter(false)}><label>搜索藏品<input value={query} onChange={e=>setQuery(e.target.value)}/></label><label>礼物分类<select value={kind} onChange={e=>setKind(e.target.value)}><option value="">全部分类</option><option value="real">现实礼物</option><option value="virtual">虚拟礼物</option><option value="world">世界物品</option></select></label><label>排序<select value={sort} onChange={e=>setSort(e.target.value)}><option value="new">日期从新到旧</option><option value="old">日期从旧到新</option></select></label><button className={s.primary} onClick={()=>setFilter(false)}>完成</button></LivingSheet>}
    {selected && <LivingSheet title={selected.title} onClose={()=>setSelected(undefined)}>
      {selected.cover && <button className={s.figure} aria-label={'预览'+selected.title} onClick={()=>{actions.preview(selected.cover!);setSelected(undefined);}}><LivingAsset id={selected.cover}/></button>}
      <p className={s.prose}>{[selected.from,selected.to && '赠予 '+selected.to,selected.date].filter(Boolean).join(' · ')}</p>
      <p className={s.prose}>{selected.note || '还没有为这份礼物写下故事。'}</p>
      {selected.link && <p className={s.prose}>{selected.link}</p>}
      <button onClick={()=>{feature(selected);setSelected(undefined);}}><Bookmark size={15}/> 设为精选</button>
      <RecordActions item={selected} actions={{...actions, edit:item=>{setSelected(undefined);actions.edit(item);},remove:item=>{setSelected(undefined);actions.remove(item);},link:item=>{setSelected(undefined);actions.link(item);}}}/>
    </LivingSheet>}
  </div>;
}

export function TaskNotebook({ data, date, actions, toggle, selectDate }: { data: LifeData; date: string; actions: ItemActions; toggle: (item: LifeItem) => void; selectDate:(date:string)=>void }) {
  const [query,setQuery] = useState('');
  const scoped = livingTasksOn(data,date), count = scoped.filter(item=>livingTaskDone(item,date)).length;
  const ratio = scoped.length ? Math.round(count/scoped.length*100) : 0;
  const monday = new Date(date+'T12:00:00'); monday.setDate(monday.getDate()-(monday.getDay()+6)%7+6);
  const dayNumbers = livingDateRange(formatIsoDate(monday),7);
  const row = (item: LifeItem) => {
    const done = livingTaskDone(item,date);
    return <article key={item.id} id={'living-record-'+item.id} className={s.checkRow}>
      <label><input type="checkbox" checked={done} onChange={()=>toggle(item)}/><span data-done={done}><b>{item.title}</b><small>{[item.tags,item.remindAt,item.date!==date?item.date:undefined].filter(Boolean).join(' · ')}</small></span></label>
      <details><summary aria-label={'管理'+item.title}>···</summary>{item.note && <p className={s.prose}>{item.note}</p>}<RecordActions item={item} actions={actions}/></details>
    </article>;
  };
  const todayRows = searchRecords(scoped,query), otherRows = searchRecords(data.items.filter(i=>i.kind==='task'&&!scoped.includes(i)),query);
  return <div className={s.page}>
    <PageTitle title="今日事项" detail={new Date(date+'T12:00:00').toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long'})} aside={<span className={s.dayNumber}>{date.slice(-2)}</span>}/>
    <section className={s.taskProgress}><span>今日进度</span><div className={s.split}><div><strong>{count}</strong> / {scoped.length}</div><b>{scoped.length?ratio+'%':'—'}</b></div><SegmentedProgress value={ratio} label="今日完成进度"/><small>一件一件，慢慢来。</small></section>
    <section className={s.paper}><SectionTitle aside={<CalendarDays size={17}/>}>事项清单</SectionTitle>
      {todayRows.map(row)}{!todayRows.length && <Empty>这一天暂无事项。</Empty>}
      <button className={s.addLine} onClick={actions.create}><Plus size={16}/> 添加一件小事</button>
    </section>
    <SectionTitle aside="WEEKLY REVIEW">本周足迹</SectionTitle>
    <div className={s.week}>{dayNumbers.map((day,index)=>{
      const work=data.items.filter(item=>item.kind==='task'&&(lifeDue(item,day)||item.checks.includes(day)));
      const complete=work.filter(item=>item.checks.includes(day)||(item.status==='done'&&!item.checks.length&&item.date===day)).length;
      return <button key={day} aria-label={day} aria-pressed={day===date} onClick={()=>selectDate(day)}><MultiRing label={work.length?complete+'/'+work.length+' 已完成':'无事项'} rings={[{label:day,value:work.length?complete/work.length*100:0}]}>{work.length>0&&complete===work.length?<Check size={14}/>:null}</MultiRing><small>{'一二三四五六日'[index]}</small></button>;
    })}</div>
    <details className={s.paper}><summary>所有事项与搜索</summary><input placeholder="搜索事项" value={query} onChange={e=>setQuery(e.target.value)}/>{otherRows.map(row)}</details>
  </div>;
}

export function LivingSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog=useRef<HTMLElement>(null);
  useEffect(()=>{
    const previous=document.activeElement;
    const frame=requestAnimationFrame(()=>dialog.current?.querySelector<HTMLElement>('button')?.focus());
    return()=>{cancelAnimationFrame(frame);if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
  },[]);
  return <div className={s.shade} onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section ref={dialog} className={s.sheet} role="dialog" aria-modal="true" aria-label={title} onKeyDown={event=>{
      if(event.key==='Escape')onClose();
      if(event.key!=='Tab')return;
      const controls=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],summary')||[]).filter(control=>control.getClientRects().length);
      if(event.shiftKey&&document.activeElement===controls[0]){event.preventDefault();controls.at(-1)?.focus();}
      if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0]?.focus();}
    }}>
      <div className={s.grip} aria-hidden="true"/><div className={s.split}><h3>{title}</h3><button aria-label="关闭" onClick={onClose}>×</button></div>
      <div className={s.sheetContent}>{children}</div>
    </section>
  </div>;
}

export function TimeReceipt({ session, data, onAccount, onReview }: { session: LifeSession; data: LifeData; onAccount: () => void; onReview?: () => void }) {
  const earned = data.ledger.find(entry=>entry.id==='session:'+session.id)?.amount;
  const time = (value?:number) => value ? new Date(value).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}) : '—';
  return <div className={s.receipt}><small>TIME RECEIPT</small><h3>时光收据</h3>
    <dl>{[['陪伴主题',session.theme],['开始',time(session.start)],['结束',time(session.end)],['有效时长',Math.floor(session.elapsed/60000)+' 分钟'],['互动记录',session.messages.length+' 条消息 · '+session.messages.filter(m=>m.image).length+' 张图片']].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <button className={s.split} onClick={onAccount}><span>共同账户</span><strong>{earned===undefined?'未入账':'+'+earned+' 时光币'}</strong></button>
    <i className={s.barcode} aria-hidden="true"/>{onReview && <button onClick={onReview}>回顾对话 <ChevronRight size={14}/></button>}
  </div>;
}

export function CompanionJournal({ data, open, onAccount }: { data: LifeData; open:(session:LifeSession)=>void; onAccount:()=>void }) {
  const [month,setMonth]=useState(new Date()), [mode,setMode]=useState('photo'), [ticket,setTicket]=useState<string>();
  const begin=formatIsoDate(new Date(month.getFullYear(),month.getMonth(),1));
  const end=formatIsoDate(new Date(month.getFullYear(),month.getMonth()+1,0));
  const days=livingDateRange(end,new Date(month.getFullYear(),month.getMonth()+1,0).getDate());
  const sessions=data.sessions.filter(session=>session.status==='ended'&&session.end&&formatIsoDate(new Date(session.end))>=begin&&formatIsoDate(new Date(session.end))<=end).sort((a,b)=>(b.end||0)-(a.end||0));
  const totals=new Map<string,number>();
  for(const session of data.sessions.filter(item=>item.status==='ended')) for(const [day,ms] of livingSessionDays(session)) if(day>=begin&&day<=end)totals.set(day,(totals.get(day)||0)+ms);
  return <div className={s.page}>
    <PageTitle title="共度的时光" detail="留下的片刻与陪伴记录。"/>
    <div className={s.period}><div className={s.split}><span>{month.toLocaleDateString('zh-CN',{year:'numeric',month:'long'})}</span><div><button aria-label="上个月" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}><ChevronLeft size={16}/></button><button aria-label="下个月" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}><ChevronRight size={16}/></button></div></div>
      <div className={s.metrics}><div><small>累计共度</small><strong>{totals.size?([...totals.values()].reduce((a,b)=>a+b,0)/3600000).toLocaleString('zh-CN',{maximumFractionDigits:1}):'—'}</strong> 小时</div><div><small>结束的陪伴</small><strong>{sessions.length}</strong> 次</div></div>
      {totals.size>0 && <div className={s.monthBars}><CapsuleBar points={days.map(day=>({label:day.slice(-2),value:(totals.get(day)||0)/60000}))} formatValue={value=>Math.round(value)+' 分钟'} label="本月每日有效陪伴时长" compact/></div>}
    </div>
    <div className={s.tabs}>{[['photo','拍立得'],['receipt','收据'],['timeline','时间轴']].map(([id,label])=><button key={id} aria-pressed={mode===id} onClick={()=>setMode(id)}>{label}</button>)}</div>
    {!sessions.length && <Empty>这个月还没有结束的陪伴。</Empty>}
    {sessions.map((session,index)=>{
      const day=formatIsoDate(new Date(session.end!)), first=index===0||formatIsoDate(new Date(sessions[index-1].end!))!==day;
      const photo=session.messages.find(m=>m.image)?.image||session.scene;
      return <div key={session.id}>{first && <SectionTitle>{dateText(day)}</SectionTitle>}
        {mode==='receipt'||ticket===session.id ? <TimeReceipt session={session} data={data} onAccount={onAccount} onReview={()=>open(session)}/> :
          <article className={mode==='timeline'?s.past:s.polaroid}>
            {mode==='photo'&&photo && <button className={s.figure} aria-label={'回顾'+session.theme} onClick={()=>open(session)}><LivingAsset id={photo}/></button>}
            <button className={s.caption} onClick={()=>open(session)}><b>{session.theme}</b>{session.summary && <span>{session.summary}</span>}<small>{Math.floor(session.elapsed/60000)} 分钟 · 查看回顾</small></button>
            {mode==='photo' && <button onClick={()=>setTicket(session.id)}>查看时光收据</button>}
          </article>}
      </div>;
    })}
  </div>;
}
