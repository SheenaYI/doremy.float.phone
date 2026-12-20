'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Bell, ChevronRight, Heart, MessageCircle, Plus, Send, ShieldCheck, Square, UserRound, Volume2 } from 'lucide-react';
import { LivingAsset } from '@/components/living/living-bond';
import { agreementProgress, agreementTypes, changeHealth, healthAgreements, healthLabels, healthNumber, healthSnapshot, type AgreementKind } from '@/lib/health-store';
import { healthKinds, type CoachMessage, type HealthData, type HealthPermission, type HealthSettings, type TrainingPlan } from '@/lib/health-types';
import { lifeId, today, type LifeData, type LifeItem } from '@/lib/living-store';
import { cancelCoach } from '@/lib/health-coach';
import { hasHealthPermission, openHealthSettings, readHealthCapabilities, requestHealthPermission, supportsHealth } from '@/lib/perception/bridge';
import { Avatar, Empty, healthIcons, Progress, Sheet } from './health-ui';
import s from './health.module.css';

export type CoachProfile = { id: string; name: string; avatar?: string | null; cover?: string | null; userName: string; userAvatar?: string | null };
const grantKinds: HealthPermission[] = [...healthKinds, 'training'];
export const stylesOfCoaching = {
  gentle: ['温柔', '到约定时间时轻轻提醒，给自己多一点余地。'],
  balanced: ['适度', '按约定提醒，训练和休息都可以灵活安排。'],
  strict: ['严格', '更频繁地跟进约定，仍由你决定何时训练或休息。'],
} as const;

export function Grants({ data, coach, act }: { data: HealthData; coach?: CoachProfile; act: (work: () => void) => void }) {
  const grants = coach ? data.settings.grants[coach.id] || [] : [];
  return <section className={s.card}><div className={s.between}><h2>允许他了解</h2><ShieldCheck size={19}/></div>
    {!coach ? <Empty>选择角色后可以逐项授权。默认不共享。</Empty> : <>
      {grantKinds.map(kind => <label className={s.check} key={kind}><input type="checkbox" checked={grants.includes(kind)} onChange={event => {
        const checked = event.target.checked;
        act(() => {
          cancelCoach(coach.id);
          changeHealth(current => {
            const existing = current.settings.grants[coach.id] || [];
            current.settings.grants[coach.id] = checked ? [...new Set([...existing, kind])] : existing.filter(item => item !== kind);
            if (!checked) {
              current.contextSince ??= {};
              current.contextSince[coach.id] = new Date().toISOString();
              delete current.observations[coach.id];
              delete current.readAt[coach.id];
            }
          });
        });
      }}/>{healthLabels[kind]}记录</label>)}
      <label className={s.check}><input type="checkbox" checked={Boolean(data.settings.regularChat[coach.id])} onChange={event => {
        const checked = event.target.checked;
        act(() => changeHealth(current => { current.settings.regularChat[coach.id] = checked; }));
      }}/>普通私聊也可读取已授权的今日摘要</label>
      <small>摘要会发送给当前配置的模型。撤销授权后停止提供对应记录，已有聊天仍保留。</small>
    </>}
  </section>;
}

export function CoachHome({ data, life, coach, openChat, choose, openAgreement, act }: {
  data: HealthData; life: LifeData; coach?: CoachProfile; openChat: () => void; choose: () => void;
  openAgreement: (item?: LifeItem) => void; act: (work: () => void) => void;
}) {
  const known = coach ? healthSnapshot(data, coach.id) : [];
  const agreements = coach ? healthAgreements(life, coach.id) : [];
  const lastRead = coach && data.readAt[coach.id];
  return <>
    <section className={s.hero}>
      <div className={s.heroImage} data-image={Boolean(coach?.cover)}><Heart size={62} aria-hidden="true"/><LivingAsset id={coach?.cover} alt={coach?.name ? coach.name + '的角色形象' : ''}/></div>
      <div className={s.heroCopy}><small><i/>{coach ? data.settings.paused ? '监督已暂停' : '角色已连接' : '等待选择角色'}</small>
        <h2>{coach ? '我的私人教练' : '选一位陪练搭档'}</h2><p>{coach ? coach.name + ' · 训练、记录与健康约定' : '从已有角色中选择，沿用他的人设和记忆。'}</p>
        {!coach && <button className={s.secondary} onClick={choose}><UserRound size={16}/>选择角色</button>}
      </div>
    </section>
    {coach && <button className={s.primary} onClick={openChat}><MessageCircle size={18}/>和我的私教聊聊</button>}
    <section className={s.card}><div className={s.between}><h2>他今天能了解的事</h2><ShieldCheck size={19}/></div>
      {known.length ? known.map(row => {
        const Icon = healthIcons[row.kind];
        return <div className={s.listRow} key={row.kind}><span className={s.iconText}><Icon size={17}/>{healthLabels[row.kind]}</span><span>{row.value}</span></div>;
      }) : <Empty>今天还没有可分享的健康记录。</Empty>}
      <small>{lastRead ? '上次成功提供摘要 · ' + new Date(lastRead).toLocaleString('zh-CN', { hour12: false }) : '私教尚未读取今日摘要'}</small>
    </section>
    <section className={s.card}><div className={s.between}><h2>我们的健康约定</h2><button className={s.icon} aria-label="新增健康约定" disabled={!coach} onClick={() => openAgreement()}><Plus size={20}/></button></div>
      {agreements.length ? agreements.map(item => {
        const done = agreementProgress(data, item);
        return <div className={s.agreement} key={item.id}>
          <button className={s.historyRow} onClick={() => openAgreement(item)}><b>{item.title}</b><span>{done} / {item.points} <ChevronRight size={15}/></span></button>
          <Progress count={done} total={item.points} label={item.title}/>
        </div>;
      }) : <Empty>还没有健康约定。</Empty>}
    </section>
    <section className={s.card} data-tone="blue"><h2>监督方式</h2><div className={s.segmented}>
      {(Object.keys(stylesOfCoaching) as HealthSettings['supervision'][]).map(style => <button aria-pressed={data.settings.supervision === style} key={style} onClick={() => act(() => changeHealth(data => { data.settings.supervision = style; }))}>{stylesOfCoaching[style][0]}</button>)}
    </div><p>{stylesOfCoaching[data.settings.supervision][1]}</p></section>
    <Grants data={data} coach={coach} act={act}/>
  </>;
}

export function CoachChat({ messages, coach, value, change, send, retry, busy, stop, plan, speak, voice, planMode }: {
  messages: CoachMessage[]; coach?: CoachProfile; value: string; change: (value: string) => void; send: () => void; retry: () => void;
  busy: boolean; stop: () => void; plan: (draft: TrainingPlan) => void; speak: (text: string) => void; voice: boolean; planMode: boolean;
}) {
  const tail = useRef<HTMLSpanElement>(null);
  useEffect(() => { tail.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length, busy]);
  return <div className={s.chat}>
    <div className={s.chatHead}><Avatar asset={coach?.avatar} name={coach?.name || '私教'}/><div><h2>{coach?.name || '我的私教'}</h2><small>{planMode ? '可以写下训练目标、器械、可用时长' : '私人教练'}</small></div></div>
    <div aria-live="polite" className={s.messages}>
      {!messages.length && <Empty>{planMode ? '想练哪里？手边有哪些器械？' : '想聊聊今天的身体感受，还是下一次训练？'}</Empty>}
      {messages.map(message => <div className={s.bubbleLine} data-user={message.role === 'user'} key={message.id}>
        <Avatar asset={message.role === 'user' ? coach?.userAvatar : coach?.avatar} name={message.role === 'user' ? coach?.userName || '我' : coach?.name || '私教'}/>
        <div className={s.bubble}><p>{message.text}</p>
          {message.plan && <div className={s.bubblePlan}><b>{message.plan.title}</b><small>{message.plan.date} · 待确认</small><ol>{message.plan.exercises.map((ex, i) => <li key={i}><span>{ex.name}</span><span>{ex.sets} × {ex.reps}</span></li>)}</ol>
            <button className={s.secondary} onClick={() => plan(message.plan!)}><Plus size={16}/>填入训练页</button></div>}
          {voice && message.role === 'assistant' && <button className={s.icon} aria-label="朗读这条回复" onClick={() => speak(message.text)}><Volume2 size={16}/></button>}
        </div>
      </div>)}
      {busy && <small className={s.thinking}>正在回复…</small>}
      <span ref={tail}/>
    </div>
    {!busy && messages.at(-1)?.role === 'user' && <button className={s.textButton} onClick={retry}>重新请求回复</button>}
    <form className={s.composer} onSubmit={event => { event.preventDefault(); send(); }}>
      <textarea aria-label="对私教说" placeholder={planMode ? '例如：30 分钟，家里只有哑铃…' : '对他说点什么…'} value={value} maxLength={2000} onChange={event => change(event.target.value)} rows={2}/>
      {busy ? <button type="button" className={s.icon} aria-label="停止生成" onClick={stop}><Square size={19}/></button>
        : <button className={s.icon} aria-label="发送消息" disabled={!value.trim() || !coach}><Send size={19}/></button>}
    </form>
  </div>;
}

export function AgreementSheet({ coach, item, close, saved }: { coach: CoachProfile; item?: LifeItem; close: () => void; saved: () => void }) {
  const [error, setError] = useState(''), [confirm, setConfirm] = useState(false);
  const [kind, setKind] = useState<AgreementKind>((item?.link?.split(':')[1] as AgreementKind | undefined) || 'training');
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const target = healthNumber(form.get('target'), 1, kind === 'training' ? 30 : 7, true)!;
      const title = String(form.get('title') || '').trim() || agreementTypes[kind];
      changeHealth((_, life) => {
        if (healthAgreements(life, coach.id).some(i => i.id !== item?.id && i.link === `health-agreement:${kind}`)) throw Error('这类健康约定已存在，请编辑原约定');
        const previous = life.items.find(i => i.id === item?.id);
        if (previous) Object.assign(previous, { title, points: target, link: `health-agreement:${kind}` });
        else life.items.push({ id: lifeId(), kind: 'goal', owner: 'both', createdAt: new Date().toISOString(), date: today(), title, note: '来自运动健康的每周约定', points: target, checks: [], status: 'open', characterId: coach.id, link: `health-agreement:${kind}` });
      });
      saved();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return <Sheet title={item ? '调整健康约定' : '新建健康约定'} onClose={close}><form className={s.form} onSubmit={save}>
    <label>约定类型<select value={kind} onChange={event => setKind(event.target.value as AgreementKind)}>{Object.entries(agreementTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>名称（选填）<input name="title" placeholder={agreementTypes[kind]} defaultValue={item?.title} maxLength={60}/></label>
    <label>每周目标次数<input name="target" type="number" required min={1} max={kind === 'training' ? 30 : 7} defaultValue={item?.points || 3}/></label>
    <small>约定同步到生活目标，进度随健康记录更新。</small>
    {error && <p className={s.error} role="alert">{error}</p>}
    {item && (confirm ? <button className={s.danger} type="button" onClick={() => {
      try { changeHealth((_, life) => { const current = life.items.find(entry => entry.id === item.id); if (current) current.status = 'archived'; }); saved(); }
      catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    }}>确认结束约定</button> : <button className={s.danger} type="button" onClick={() => setConfirm(true)}>结束约定</button>)}
    <div className={s.stickySave}><button className={s.primary}>保存约定</button></div>
  </form></Sheet>;
}

export function HealthSettingsView({ data, coach, characters, patch, act, deviceSync, living, dataManagement, api, deviceSources }: {
  data: HealthData; coach?: CoachProfile; characters: { id: string; name: string }[];
  patch: (settings: Partial<HealthSettings>) => void; act: (work: () => void) => void;
  deviceSources?: ReactNode;
  deviceSync: () => void; living: () => void; dataManagement: () => void; api: () => void;
}) {
  const settings = data.settings, device = supportsHealth(), health = readHealthCapabilities(), granted = hasHealthPermission();
  return <>
    <section className={s.card}><h2>私人教练</h2>
      <label className={s.form}>角色<select aria-label="角色" value={settings.characterId} onChange={event => patch({ characterId: event.target.value })}>
        <option value="">沿用生活默认角色</option>{characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}</select></label>
      <label className={s.check}><input type="checkbox" checked={settings.voice} onChange={event => patch({ voice: event.target.checked })}/>显示角色语音按钮</label>
      <button className={s.textButton} onClick={api}>系统 API 与角色绑定 <ChevronRight size={16}/></button>
    </section>
    <Grants data={data} coach={coach} act={act}/>
    <section className={s.card}><h2 className={s.iconText}><Bell size={18}/>监督与通知</h2>
      <label className={s.check}><input type="checkbox" checked={settings.paused} onChange={event => patch({ paused: event.target.checked })}/>暂停监督</label>
      <label className={s.check}><input type="checkbox" checked={Boolean(settings.proactiveSince)} onChange={event => {
        if (!event.target.checked && coach) cancelCoach(coach.id);
        patch({ proactiveSince: event.target.checked ? new Date().toISOString() : undefined });
      }}/>允许私教主动发消息</label>
      <small>开启后，训练与获授权的健康事件可在 F 运行时触发关心消息。请求使用已配置的模型。</small>
      <label className={s.check}><input type="checkbox" checked={settings.reminders} onChange={event => patch({ reminders: event.target.checked })}/>接收健康约定提醒</label>
      <label className={s.form}>提醒间隔（天）<select value={settings.reminderDays} onChange={event => patch({ reminderDays: Number(event.target.value) })}>
        {[1, 2, 3, 7].map(days => <option key={days} value={days}>{days} 天</option>)}</select></label>
      <p>约定提醒沿用生活的提醒时间和免打扰。达到约定后，本周停止提醒。</p><button className={s.textButton} onClick={living}>打开生活提醒设置 <ChevronRight size={16}/></button>
    </section>
    <section className={s.card}><h2>设备连接</h2>
      <p>{!device ? '当前环境未提供健康连接，可以继续手动记录。' : !health.healthAvailable ? 'Health Connect 不可用，可能需要安装或更新。' : granted ? 'Health Connect · 已授权读取最近一次睡眠' : 'Health Connect · 等待系统睡眠授权'}</p>
      {device && <div className={s.actions}>{health.healthAvailable && !granted && <button className={s.secondary} onClick={() => { requestHealthPermission(); deviceSync(); }}>请求睡眠权限</button>}
        {granted && <button className={s.secondary} onClick={deviceSync}>刷新睡眠</button>}<button className={s.textButton} onClick={openHealthSettings}>系统健康设置</button></div>}
    </section>
    {deviceSources}
    <section className={s.card}><h2>外观与首页</h2>
      <div className={s.columns}><label className={s.form}>配色<select aria-label="配色" value={settings.palette} onChange={event => patch({ palette: event.target.value as HealthSettings['palette'] })}><option value="guava">芭乐</option><option value="citrus">柑橘</option></select></label>
        <label className={s.form}>外观<select aria-label="外观" value={settings.theme} onChange={event => patch({ theme: event.target.value as HealthSettings['theme'] })}><option value="auto">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label></div>
      {grantKinds.map(kind => <label className={s.check} key={kind}><input type="checkbox" checked={!settings.hidden.includes(kind)} onChange={event => patch({ hidden: event.target.checked ? settings.hidden.filter(item => item !== kind) : [...settings.hidden, kind] })}/>首页显示{healthLabels[kind]}</label>)}
    </section>
    <section className={s.card}><h2>活动目标（选填）</h2>
      {([['steps', '步数', 200000], ['minutes', '运动分钟', 1440], ['calories', '活动消耗 kcal', 20000]] as const).map(([key, label, max]) => <label className={s.form} key={key}>{label}<input type="number" min={1} max={max} key={settings.goals[key]} defaultValue={settings.goals[key]} onBlur={event => {
        const input = event.currentTarget;
        if (input.validity.valid) {
          const next = input.value === '' ? undefined : input.valueAsNumber;
          if (next !== settings.goals[key]) patch({ goals: { ...settings.goals, [key]: next } });
        } else input.reportValidity();
      }}/></label>)}
    </section>
    <section className={s.card}><h2>数据管理</h2><p>健康与训练记录随生活模块备份，经期沿用已有经期数据项。</p><button className={s.textButton} onClick={dataManagement}>打开数据管理 <ChevronRight size={16}/></button></section>
  </>;
}
