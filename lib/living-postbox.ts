import { createCustomAppNotification, getCustomAppBadge, loadCustomAppNotifications, markCustomAppNotificationsRead, setCustomAppBadge } from './custom-app-host-api';
import type { InstalledCustomApp } from './custom-app-types';
import type { LifeData } from './living-store';

const id = 'float.living';
const host: InstalledCustomApp = {
  id, name:'生活', version:'1.0.0',
  manifest:{id,name:'生活',version:'1.0.0'},
  permissions:[], entryHtml:'', assets:{}, installedAt:'', updatedAt:'',
};
export const LIVING_REMINDER_EVENT = 'float-living-paper-reminder';

export type LivingNoticeSource = { kind:'reminder'|'letter'|'ledger'|'achievement'; view:string; recordId?:string; key?:string; occurredAt?:string };
export function postLifeNotice(key:string,title:string,body:string,source:LivingNoticeSource) {
  const existing=loadCustomAppNotifications(id).find(item=>item.id===key);
  return existing??createCustomAppNotification(host,{id:key,title,body,data:source,badgeDelta:0});
}
export const lifeNoticeTime=(notice:{createdAt:string;data?:Record<string,unknown>})=>{
  const at=typeof notice.data?.occurredAt==='string'?Date.parse(notice.data.occurredAt):NaN;
  return Number.isFinite(at)?at:Date.parse(notice.createdAt);
};
export const loadLifeNotices=()=>loadCustomAppNotifications(id).sort((a,b)=>lifeNoticeTime(b)-lifeNoticeTime(a));
export function readLifeNotice(key?:string) {
  const notices=markCustomAppNotificationsRead(id,key);
  setCustomAppBadge(id,notices.filter(item=>item.appId===id&&!item.readAt).length);
}
export function syncLifePostbox(data:LifeData) {
  const known=new Set(loadLifeNotices().map(item=>item.id));
  const candidates=[
    ...data.items.filter(item=>item.kind==='wish'&&item.status==='pending'&&item.owner==='character').map(item=>({key:'letter-'+item.id,title:'一封新的心愿信',body:'来自角色，有一件想一起完成的事。',source:{kind:'letter',view:'wish',recordId:item.id,occurredAt:item.createdAt} as const})),
    ...data.ledger.slice(-35).map(entry=>({key:'ledger-'+entry.id.replace(/[^a-zA-Z0-9_-]/g,'-'),title:entry.amount<0?'共同账户支出':'共同账户入账',body:(entry.amount>0?'+':'')+entry.amount+' 时光币',source:{kind:'ledger',view:'account',recordId:entry.id,occurredAt:entry.at} as const})),
  ];
  for(const candidate of candidates)if(!known.has(candidate.key))postLifeNotice(candidate.key,candidate.title,candidate.body,candidate.source);
  const unread=loadLifeNotices().filter(item=>!item.readAt).length;
  if(getCustomAppBadge(id)!==unread)setCustomAppBadge(id,unread);
}
