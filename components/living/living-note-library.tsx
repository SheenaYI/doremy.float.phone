'use client';

import { useRef, useState } from 'react';
import { BookOpen, Grip, ImagePlus, Leaf, List, Pin, Plus, Search } from 'lucide-react';
import { saveThemeAssetFromBlob } from '@/lib/theme-storage';
import type { MemoFolder, MemoNote, MemoPresentation } from '@/lib/memo-archive-storage';
import { LivingAsset } from './living-bond';
import { Empty, LivingSheet, PageTitle, SectionTitle } from './living-editorial';
import s from './living-editorial.module.css';

const colors=['linen','sage','rose','gold'] as const;
const clamp=(value:number,max:number)=>Math.min(max,Math.max(value,0));

export function LivingNoteLibrary({notes,folders,open,create,update,plain,organize}: {
  notes:MemoNote[];folders:MemoFolder[];open:(id:string)=>void;create:()=>void;
  update:(note:MemoNote,patch:Partial<MemoPresentation>)=>Promise<void>;plain:(body:string)=>string;organize?:(note:MemoNote)=>void;
}) {
  const [tab,setTab]=useState<'board'|'book'>('board'),[query,setQuery]=useState(''),[list,setList]=useState(false),[book,setBook]=useState('all'),[bookOpen,setBookOpen]=useState(false),[paper,setPaper]=useState<string>(),[problem,setProblem]=useState('');
  const board=useRef<HTMLDivElement>(null), drag=useRef<{id:string;startX:number;startY:number;x:number;y:number;width:number;height:number;maxX:number;maxY:number}|null>(null);
  const [moving,setMoving]=useState<{id:string;x:number;y:number}>();
  const all=notes.filter(note=>!note.archived&&!note.deletedAt);
  const visible=all.filter(note=>!query||[note.title,plain(note.body),...note.tags].some(value=>value.toLowerCase().includes(query.toLowerCase())));
  const notesInBook=visible.filter(note=>book==='all'||note.folderId===book);
  const selected=all.find(note=>note.id===paper), folder=folders.find(item=>item.id===book);
  const save=async(note:MemoNote,patch:Partial<MemoPresentation>)=>{try{await update(note,patch);setProblem('');}catch(e){setProblem(e instanceof Error?e.message:'便签样式未保存');}};
  const ordered=[...visible].sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updatedAt-a.updatedAt);
  const position=(note:MemoNote,index:number)=>({x:clamp(moving?.id===note.id?moving.x:note.presentation?.x??(index%2)*.51,note.presentation?.size==='large'?.42:.52),y:clamp(moving?.id===note.id?moving.y:note.presentation?.y??Math.floor(index/2)*.25,.76)});
  const attach=async(note:MemoNote,file?:File)=>{if(!file)return;try{await save(note,{image:await saveThemeAssetFromBlob(file,'bg')});}catch(e){setProblem(String(e));}};
  return <div className={s.page}>
    <PageTitle title="随手记" aside={<button aria-label="新建手记" onClick={create}><Plus/></button>}/>
    <div className={s.tabs}><button aria-pressed={tab==='board'} onClick={()=>setTab('board')}>便签墙</button><button aria-pressed={tab==='book'} onClick={()=>setTab('book')}>珍藏笔记</button></div>
    <label className={s.noteSearch}><Search size={16}/><input aria-label="搜索便签与笔记" placeholder="搜索标题、正文、标签" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {tab==='board'?<>
      <div className={s.split}><small>{visible.length} 张便签</small><button aria-pressed={list} onClick={()=>setList(!list)}><List size={15}/> {list?'自由排列':'列表模式'}</button></div>
      {ordered.length>0?<div ref={board} className={s.noteBoard} data-list={list} style={{minHeight:list?undefined:Math.max(330,Math.ceil(Math.min(ordered.length,12)/2)*112)}}>
        {(list?ordered:ordered.slice(0,12)).map((note,index)=>{
          const {x,y}=position(note,index), intro=plain(note.body).trim().slice(0,105);
          const paperTone=note.presentation?.color||colors[index%colors.length];
          const layout=list?undefined:{left:x*100+'%',top:(note.presentation?.y===undefined&&moving?.id!==note.id?Math.floor(index/2)/Math.max(4,Math.ceil(Math.min(ordered.length,12)/2)+.2):y)*100+'%',zIndex:moving?.id===note.id?100:note.presentation?.layer??(note.pinned?20:1)};
          return <article className={s.sticky} key={note.id} data-tone={paperTone} data-size={note.presentation?.size||'regular'} style={layout}>
            <button className={s.noteEntry} onClick={()=>open(note.id)}><b>{note.pinned&&<Pin size={13}/>} {note.title}</b>{note.presentation?.image&&<LivingAsset id={note.presentation.image}/>}<span>{intro||note.todos.slice(0,2).map(todo=>todo.text).join(' · ')}</span><small>{new Date(note.updatedAt).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})}</small></button>
            <div className={s.noteTools}><button aria-label={'调整 '+note.title} onClick={()=>setPaper(note.id)}>···</button>{!list && <button className={s.dragGrip} aria-label={'移动 '+note.title} onPointerDown={event=>{
              const bounds=board.current!.getBoundingClientRect(),tile=event.currentTarget.closest('article')!.getBoundingClientRect();
              const currentX=(tile.left-bounds.left)/bounds.width,currentY=(tile.top-bounds.top)/bounds.height;
              drag.current={id:note.id,startX:event.clientX,startY:event.clientY,x:currentX,y:currentY,width:bounds.width,height:bounds.height,maxX:Math.max(0,1-tile.width/bounds.width),maxY:Math.max(0,1-tile.height/bounds.height)};
              event.currentTarget.setPointerCapture(event.pointerId);
            }} onPointerMove={event=>{const d=drag.current;if(d?.id===note.id)setMoving({id:d.id,x:clamp(d.x+(event.clientX-d.startX)/d.width,d.maxX),y:clamp(d.y+(event.clientY-d.startY)/d.height,d.maxY)});}} onPointerUp={()=>{if(moving?.id===note.id)void save(note,{x:moving.x,y:moving.y,layer:1+Math.max(20,...all.map(item=>item.presentation?.layer||0))});drag.current=null;setMoving(undefined);}} onPointerCancel={()=>{drag.current=null;setMoving(undefined);}} onKeyDown={event=>{
              const offset:Record<string,[number,number]>={ArrowLeft:[-.03,0],ArrowRight:[.03,0],ArrowUp:[0,-.03],ArrowDown:[0,.03]};
              if(!offset[event.key])return;event.preventDefault();const [dx,dy]=offset[event.key];void save(note,{x:clamp(x+dx,.52),y:clamp(y+dy,.76)});
            }}><Grip size={15}/></button>}</div>
          </article>;
        })}
      </div>:<Empty>还没有便签，写下今天想留住的一句。</Empty>}
      {!list&&ordered.length>12&&<button onClick={()=>setList(true)}>在列表查看全部 {ordered.length} 张</button>}
      {organize&&ordered[0]&&<button className={s.period} onClick={()=>organize(ordered[0])}>整理最新手记 <span aria-hidden="true">↗</span></button>}
    </>:<>
      <label>选择珍藏簿<select value={book} onChange={e=>{setBook(e.target.value);setBookOpen(false);}}><option value="all">全部手记</option>{folders.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <button className={s.bookCover} aria-expanded={bookOpen} onClick={()=>setBookOpen(!bookOpen)} style={folder&&/^#[0-9A-Fa-f]{6}$/.test(folder.color)?{borderColor:folder.color}:undefined}>
        <Leaf size={37} strokeWidth={1}/><strong>{folder?.name||'珍藏笔记'}</strong><small>THINGS WORTH KEEPING</small><BookOpen size={16}/><span>{bookOpen?'合上珍藏簿':'翻开珍藏簿'}</span>
      </button>
      <SectionTitle aside={'共 '+notesInBook.length+' 篇'}>珍藏目录</SectionTitle>
      {bookOpen&&notesInBook[0]&&<article className={s.paper}><h3>{notesInBook[0].title}</h3><p className={s.prose}>{plain(notesInBook[0].body).slice(0,240)}</p><button onClick={()=>open(notesInBook[0].id)}>阅读这一页</button></article>}
      {notesInBook.map(note=><button key={note.id} className={s.ledger} onClick={()=>open(note.id)}><BookOpen size={17}/><b>{note.title}</b><small>{new Date(note.updatedAt).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})}</small></button>)}
      {!notesInBook.length&&<Empty>这本珍藏簿还没有手记。</Empty>}
    </>}
    {selected&&<LivingSheet title="便签外观" onClose={()=>setPaper(undefined)}>
      <label>纸张<select value={selected.presentation?.color||'linen'} onChange={e=>void save(selected,{color:e.target.value as MemoPresentation['color']})}>{colors.map((value,i)=><option key={value} value={value}>{['米白','雾绿','浅玫瑰','暖黄'][i]}</option>)}</select></label>
      <label>大小<select value={selected.presentation?.size||'regular'} onChange={e=>void save(selected,{size:e.target.value==='large'?'large':'regular'})}><option value="regular">常规</option><option value="large">宽页</option></select></label>
      <label><ImagePlus size={16}/>选择便签图片<input type="file" accept="image/*" onChange={e=>void attach(selected,e.target.files?.[0])}/></label>
      {selected.presentation?.image&&<button onClick={()=>void save(selected,{image:undefined})}>移除图片</button>}
      <button onClick={()=>void save(selected,{x:undefined,y:undefined,layer:undefined})}>恢复自动排列位置</button>
    </LivingSheet>}
    {problem&&<p role="alert">{problem}</p>}
  </div>;
}
