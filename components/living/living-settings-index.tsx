'use client';
import { Bell, BookOpen, CalendarHeart, Database, Heart, LayoutGrid, Shield, SlidersHorizontal, Wallet } from 'lucide-react';
import { MenuGroup } from '@/components/ui/menu-group';
import { PageTitle, SectionTitle } from './living-editorial';
import s from './living-editorial.module.css';

export type LivingSettingsSection = 'appearance'|'anniversary'|'widgets'|'calendar'|'notices'|'account'|'memory'|'privacy'|'data'|'api';
export function LivingSettingsIndex({open,theme}: {open:(section:LivingSettingsSection)=>void;theme:'light'|'dark'|'auto'}) {
  return <div className={s.page}><PageTitle title="设置"/>
    <div className={s.settingsBrand}><span><Heart size={22} strokeWidth={1.5}/></span><div><h3>生活</h3><small>THE ART OF LIVING</small></div></div>
    <SectionTitle>外观与个性化</SectionTitle>
    <div className={s.settingsGroup}><MenuGroup items={[
      {icon:LayoutGrid,label:'外观与首页',right:theme==='auto'?'跟随系统':theme==='dark'?'深色':'浅色',onClick:()=>open('appearance')},
      {icon:CalendarHeart,label:'纪念日样式',onClick:()=>open('anniversary')},
      {icon:CalendarHeart,label:'日历显示与颜色',onClick:()=>open('calendar')},
      {icon:LayoutGrid,label:'桌面小组件',onClick:()=>open('widgets')},
    ]}/></div>
    <SectionTitle>陪伴与通知</SectionTitle>
    <div className={s.settingsGroup}><MenuGroup items={[
      {icon:Bell,label:'陪伴与通知',onClick:()=>open('notices')},
      {icon:BookOpen,label:'记忆与聊天同步',onClick:()=>open('memory')},
    ]}/></div>
    <SectionTitle>数据与服务</SectionTitle>
    <div className={s.settingsGroup}><MenuGroup items={[
      {icon:Wallet,label:'共同账户规则',onClick:()=>open('account')},
      {icon:Shield,label:'隐私与权限',onClick:()=>open('privacy')},
      {icon:Database,label:'数据管理',onClick:()=>open('data')},
      {icon:SlidersHorizontal,label:'API 配置',onClick:()=>open('api')},
    ]}/></div>
  </div>;
}
