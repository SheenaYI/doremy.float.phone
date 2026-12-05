'use client';
import { LIVING_DISPLAY_DEFAULTS, type LifeData, type LivingDisplay } from '@/lib/living-store';
import { LivingBond } from './living-bond';
import { LIVING_NATIVE_WIDGETS, pinLivingNativeWidget, type NativeLivingKind } from '@/lib/living-native-widget';

export function LivingDisplaySettings({ data, patch, pick, onNotice, section }: { section?: 'anniversary' | 'notices' | 'widgets' | 'appearance'; data: LifeData; patch: (value: Partial<LifeData['settings']>) => void; pick: (done: (id: string) => void) => void; onNotice: (text: string) => void }) {
  const display = { ...LIVING_DISPLAY_DEFAULTS, ...data.settings.display };
  const update = (value: Partial<LivingDisplay>) => patch({ display: { ...display, ...value } });
  const anniversaries = data.items.filter(i => i.kind === 'anniversary' && !['archived', 'rejected'].includes(i.status));
  return <section aria-label="首页显示设置" style={{ display: 'grid', gap: 14 }}>
    {(!section || section==='anniversary') && <><h3>首页 · 相伴时光</h3>
    <LivingBond data={data} compact/>
    <label>纪念组件样式<select value={display.style} onChange={e => update({ style: e.target.value as LivingDisplay['style'] })}><option value="ecg">心电图 · 相伴时光</option><option value="ticket">机票 · 一起出发</option><option value="time">时间 · 纪念进度</option><option value="rings">圆环 · 多个期待</option></select></label>
    <p>心电波形与条码为装饰，不代表健康测量或真实票据。</p>
    <label>天数显示<select value={display.mode} onChange={e => update({ mode: e.target.value as LivingDisplay['mode'] })}><option value="countup">正计时 · 已经相伴</option><option value="countdown">倒计时 · 下一纪念日</option></select></label>
    <p>时间与圆环样式显示纪念日倒计时；不选择记录时自动显示最近的纪念日。</p>
    {anniversaries.map(item => <label key={item.id}><input type="checkbox" checked={display.anniversaryIds.includes(item.id)} onChange={e => update({ anniversaryIds: e.target.checked ? [...display.anniversaryIds, item.id] : display.anniversaryIds.filter(id => id !== item.id) })}/>{item.title}</label>)}
    <label>相伴主题色<input type="color" value={display.accent} onChange={e => update({ accent: e.target.value })}/></label>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><button onClick={() => pick(id => update({ userAvatar: id }))}>自定义我的头像</button><button onClick={() => pick(id => update({ roleAvatar: id }))}>自定义角色头像</button><button onClick={() => pick(id => update({ background: id }))}>设置相伴背景</button></div>
    {(display.userAvatar || display.roleAvatar || display.background) && <button onClick={() => update({ userAvatar: undefined, roleAvatar: undefined, background: undefined })}>恢复角色头像与渐变背景</button>}
    </>}{(!section||section==='appearance')&&<label>共度首页样式<select value={display.companionStyle} onChange={e => update({ companionStyle: e.target.value as LivingDisplay['companionStyle'] })}><option value="data">数据卡片 · 本周时长与近七天</option><option value="cover">沉浸封面 · 场景与时长</option></select></label>}
    {(!section||section==='notices')&&<><h3>陪伴默认频率</h3>
    <label>默认消息间隔（分钟）<input type="number" min={1} max={180} value={data.settings.interval} onChange={e => patch({ interval: Math.max(1, Math.min(180, Number(e.target.value) || 10)) })}/></label>
    <label>每几条角色回复显示一次语音气泡<input type="number" min={1} max={20} value={data.settings.voiceEvery || 1} onChange={e => patch({ voiceEvery: Math.max(1, Math.min(20, Math.floor(Number(e.target.value) || 1))) })}/></label>
    <p>1 为每条都显示。开启本次语音后，首次点击气泡才会调用角色 TTS。</p>
    <label><input type="checkbox" checked={data.settings.backgroundMessages === true} onChange={e => patch({ backgroundMessages: e.target.checked })}/>默认允许退到后台后定期互动</label>
    <p>沿用 F 后台计时与通知通道；进程被关闭后不保证自动生成，重新打开只恢复计时，不补发积压消息。</p>
    </>}{(!section||section==='widgets')&&<><h3>生活桌面组件</h3>
    <p>F 内桌面：在原有组件管理中选择“生活”系列。安卓系统桌面：选择下方组件添加，需要支持组件通道的安卓壳。</p>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{Object.entries(LIVING_NATIVE_WIDGETS).map(([kind, name]) => <button key={kind} onClick={() => { try { pinLivingNativeWidget(kind as NativeLivingKind); onNotice('已发送到系统，请在桌面确认添加。'); } catch (e) { onNotice(e instanceof Error ? e.message : '暂时无法添加'); } }}>添加{name}</button>)}</div>
    <p>安卓桌面显示最近同步的快照，整块点击打开 F。独立配置保留已有留言组件；后台关闭后不会伪造实时刷新。</p>
    {data.settings.nativeWidgets?.length ? <button onClick={() => patch({ nativeWidgets: [] })}>暂停生活系统组件的数据同步</button> : null}
    </>}
  </section>;
}
