'use client';
import { useEffect, useState, type CSSProperties } from 'react';
import { UserRound, ArrowUpRight, Heart } from 'lucide-react';
import { loadCharacters } from '@/lib/character-storage';
import { resolveUserIdentity } from '@/lib/settings-storage';
import { getThemeAssetDataUrl } from '@/lib/theme-storage';
import { livingAnniversaries, livingTogetherDays, LIVING_DISPLAY_DEFAULTS, today, type LifeData, type LivingDisplay } from '@/lib/living-store';
import { Metric, MultiRing, SegmentedProgress, Waveform } from '@/components/data-viz/charts';
import styles from './living-dashboard.module.css';

export function LivingAsset({ id, alt = '', className }: { id?: string | null; alt?: string; className?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => { let alive = true; setUrl(''); if (id) {
    if (/^(data:image\/|https?:\/\/|blob:)/.test(id)) setUrl(id);
    else void getThemeAssetDataUrl(id).then(value => { if (alive) setUrl(value || ''); });
  } return () => { alive = false; }; }, [id]);
  return url ? <img className={className} src={url} alt={alt} onError={()=>setUrl('')}/> : null;
}
export function livingDisplay(data: LifeData): LivingDisplay { return { ...LIVING_DISPLAY_DEFAULTS, ...data.settings.display }; }

export function LivingBond({ data, onOpen, compact = false, styleOverride, density = 'normal' }: { data: LifeData; onOpen?: () => void; compact?: boolean; styleOverride?: LivingDisplay['style']; density?: 'normal' | 'widget' }) {
  const display = livingDisplay(data), date = today(), all = livingAnniversaries(data, date);
  const selected = display.anniversaryIds.length ? all.filter(a => display.anniversaryIds.includes(a.item.id)) : all;
  const countFrom = display.anniversaryIds.map(id=>data.items.find(i=>i.kind==='anniversary'&&i.id===id)).find(Boolean);
  const next = selected[0], days = livingTogetherDays(countFrom?.date || data.settings.since, date);
  const role = loadCharacters().find(c => c.id === data.settings.characterId), user = resolveUserIdentity(role?.id);
  const kind = styleOverride || display.style;
  const accent = /^#[\da-f]{6}$/i.test(display.accent) ? display.accent : LIVING_DISPLAY_DEFAULTS.accent;
  const number = display.mode === 'countdown' ? next?.days : days;
  const label = display.mode === 'countdown' ? (next?.item.title || '下一次纪念日') : (countFrom?.title || '已经相伴');
  const rgb=accent.slice(1).match(/../g)!.map(c=>parseInt(c,16));
  const ink=!display.background&&(rgb[0]*.299+rgb[1]*.587+rgb[2]*.114)>180?'#274b41':'#f6faf6';
  const content = kind === 'ticket' ? <>
    <div className={styles.ticketNames}><div><small>DEPARTURE · 相遇</small><strong>{user?.name || '我'}</strong><span>{data.settings.since || '等待填写相遇日期'}</span></div><Heart size={17} strokeWidth={1.4}/><div><small>DESTINATION · 有你</small><strong>{role?.name || 'TA'}</strong><span>{next ? next.date : '等待下一次纪念'}</span></div></div>
    <div className={styles.ticketTear}><Metric value={number === null || number === undefined ? '—' : number.toLocaleString()} unit="天" label={label}/><div className={styles.barcode} aria-hidden="true"/></div>
    <footer><span>下一站 · {next?.item.title || '添加一个特别的日子'}</span><span>TOGETHER ↗</span></footer>
  </> : kind === 'time' ? <>
    <div className={styles.timeTop}><span>时间里，有彼此。</span><Metric value={next?.days ?? '—'} unit="天后" label={next?.item.title || '下一次纪念日'}/></div>
    <SegmentedProgress value={next?.progress || 0} label={`距离${next?.item.title || '下一纪念日'}的纪念进度`}/>
    <div className={styles.timeEnds}><div><small>{next?.item.repeat === 'yearly' && next.start >= next.item.date ? '上一个纪念日' : '旅程起点'}</small><span>{next?.start || data.settings.since || '尚未设置'}</span></div><div><small>下一个纪念日</small><span>{next?.date || '尚未设置'}</span></div></div>
    <footer><span>已经相伴 {days === null ? '—' : days.toLocaleString()} 天</span><ArrowUpRight size={15}/></footer>
  </> : kind === 'rings' ? <div className={styles.bondRings}><MultiRing rings={selected.slice(0, 3).map(a => ({ label: a.item.title, value: a.progress }))} label="纪念日周期进度"><strong>{next?.days ?? '—'}</strong><small>{next ? '天后' : '待设置'}</small></MultiRing><div>{selected.length ? selected.slice(0, 3).map((a, i) => <div className={styles.ringLegend} key={a.item.id}><i data-ring={i}/><span>{a.item.title}<small>{a.date}</small></span><strong>{a.days}<small> 天</small></strong></div>) : <p>从纪念日里选择<br/>想一起期待的日子。</p>}</div></div> : <>
    <div className={styles.ecgMain}><div className={styles.avatars}><span><LivingAsset id={display.userAvatar || user?.avatarUrl}/><UserRound size={24} strokeWidth={1.2}/></span><span><LivingAsset id={display.roleAvatar || role?.avatar}/><UserRound size={24} strokeWidth={1.2}/></span></div><Metric value={number === null || number === undefined ? '—' : number.toLocaleString()} unit="天" label={label}/><Waveform/></div>
    <footer><span>OUR DAYS TOGETHER</span><span>{next ? `${next.item.title} · ${next.days === 0 ? '就是今天' : `${next.days}天后`}` : '设置属于我们的日子'} <ArrowUpRight size={13}/></span></footer>
  </>;
  return <section className={styles.hero} data-bond-style={kind} data-compact={compact} data-density={density} style={{ '--bond-accent': accent, '--bond-ink': ink } as CSSProperties} aria-label="在一起的时光">
    {density !== 'widget' && display.background && <LivingAsset id={display.background} className={styles.heroBackground}/>}
    {!compact && <div className={styles.heroIntro}><div><span>{new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase()}</span><h2>生活.</h2><p>每一天，都有值得珍藏的事。</p></div><strong>{date.slice(-2)}</strong></div>}
    {onOpen ? <button className={styles.bondButton} onClick={onOpen} aria-label="查看纪念日与相伴时光">{content}</button> : <div className={styles.bondButton}>{content}</div>}
  </section>;
}
