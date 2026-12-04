'use client';
import { Bell, Bookmark, Check, CheckCheck, Flower2, Mail, Stamp, Target, Wallet, X } from 'lucide-react';
import type { CustomAppNotification } from '@/lib/custom-app-host-api';
import { Empty, LivingSheet, PageTitle, SectionTitle } from './living-editorial';
import { lifeNoticeTime } from '@/lib/living-postbox';
import s from './living-editorial.module.css';

export function LifeToast({message,close}: {message:string;close:()=>void}) {
  return <div className={s.toast} role="status"><span><Check size={16}/></span><div>{message}</div><button aria-label="关闭提示" onClick={close}><X size={16}/></button></div>;
}
export function LifePaperReminder({notice,close,snooze,open}: {notice:CustomAppNotification;close:()=>void;snooze:()=>void;open:()=>void}) {
  return <LivingSheet title="生活提醒" onClose={close}><div className={s.reminderPaper}>
    <div className={s.split}><Bell size={17}/><time>{new Date(notice.createdAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time></div>
    <h3>{notice.title}</h3>{notice.body&&<p>{notice.body}</p>}
    <div className={s.reminderActions}><button onClick={snooze}>稍后提醒</button><button className={s.primary} onClick={open}>前往记录</button></div>
  </div></LivingSheet>;
}
export function LifeCertificate({title,body,close,save}: {title:string;body:string;close:()=>void;save:()=>void}) {
  return <LivingSheet title="纪念凭证" onClose={close}><div className={s.certificate}>
    <div className={s.seal} data-motif={title==='心愿盛放'?'bloom':title==='旅程抵达'?'arrival':'goal'}>{title==='心愿盛放'?<Flower2 size={37} strokeWidth={1.4}/>:title==='旅程抵达'?<Stamp size={32} strokeWidth={1.4}/>:<Check size={34} strokeWidth={1.5}/>}</div>
    <h3>{title}</h3><p>{body}</p>
    <button className={s.primary} onClick={save}><Bookmark size={15}/> 收藏凭证</button><button onClick={close}>稍后再看</button>
  </div></LivingSheet>;
}
export function Postbox({notices,readAll,open}: {notices:CustomAppNotification[];readAll:()=>void;open:(notice:CustomAppNotification)=>void}) {
  const unread=notices.filter(note=>!note.readAt).length;
  return <div className={s.page}>
    <PageTitle title="来信" detail={unread ? unread+' 封未读' : '生活的提醒和收藏事件'} aside={<button disabled={!unread} aria-label="全部已读" onClick={readAll}><CheckCheck size={19}/></button>}/>
    {!notices.length&&<Empty>信箱里还没有来信或提醒。</Empty>}
    {notices.map((notice,index)=>{
      const timestamp=new Date(lifeNoticeTime(notice)), previous=index?new Date(lifeNoticeTime(notices[index-1])):null;
      const kind=notice.data?.kind, Icon=kind==='letter'?Mail:kind==='ledger'?Wallet:kind==='achievement'?Target:Bell;
      return <div key={notice.id}>{previous?.toDateString()!==timestamp.toDateString()&&<SectionTitle>{timestamp.toDateString()===new Date().toDateString()?'今天':timestamp.toLocaleDateString('zh-CN',{month:'long',day:'numeric'})}</SectionTitle>}
        <button className={s.post} data-unread={!notice.readAt} data-letter={kind==='letter'} onClick={()=>open(notice)}>
          <span><Icon size={18}/></span><div><small>{kind==='letter'?'来自角色':kind==='ledger'?'共同账户':'生活提醒'}{!notice.readAt?' · 未读':''}</small><b>{notice.title}</b>{notice.body&&<p>{notice.body}</p>}</div><time>{timestamp.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time>
        </button>
      </div>;
    })}
  </div>;
}
