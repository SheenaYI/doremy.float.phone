import { livingAnniversaries, livingPublicView, lifeBalance, livingTogetherDays, loadLiving, changeLiving, type LifeData } from './living-store';
import { livingInsights, livingTasksOn, livingTaskDone } from './living-insights';
import { loadWidgetProfiles, saveWidgetProfile } from './widget/storage';
import { hasWidgetBridge, pushWidgetProfileHtml, requestPinWidgetProfile, syncWidgetProfileCatalog } from './widget/bridge';

export const LIVING_NATIVE_WIDGETS = { anniversary: '纪念日', ticket: '相伴机票', together: '共度此刻', wish: '共同心愿', task: '今日事项', collection: '生活小组件集合' } as const;
export type NativeLivingKind = keyof typeof LIVING_NATIVE_WIDGETS;
const escape = (value: unknown) => String(value).replace(/[{}&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '{': '&#123;', '}': '&#125;' }[c]!));
/** Native uses the existing script-free, offline HTML renderer. No keys, model calls or private health records. */
export function renderLivingNativeWidget(source: LifeData, kind: NativeLivingKind, now = Date.now()) {
  const data = livingPublicView(source);
  const dark=data.settings.theme==='dark'||(data.settings.theme==='auto'&&typeof window!=='undefined'&&window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const stats = livingInsights(data, now), next = livingAnniversaries(data, stats.date).find(a=>!data.settings.display?.anniversaryIds?.length||data.settings.display.anniversaryIds.includes(a.item.id)), tasks = livingTasksOn(data, stats.date), done = tasks.filter(t => livingTaskDone(t, stats.date)).length;
  const days = livingTogetherDays(data.settings.since, stats.date), wish = data.items.find(i => i.kind === 'wish' && i.status === 'open');
  let body: string;
  if (kind === 'anniversary') body = `<div class="number">${next?.days ?? '—'}<small>天后</small></div><p>${escape(next?.item.title || '添加一个特别的日子')}</p><div class="track"><i style="width:${next?.progress || 0}%"></i></div><p>${escape(next?.date || '')}</p>`;
  else if (kind === 'ticket') body = `<p>DEPARTURE · ${escape(data.settings.since || '相遇日期待填写')}</p><div class="number">${days ?? '—'}<small>天相伴</small></div><div class="tear"></div><p>下一站 · ${escape(next?.item.title || '下一次纪念')}</p><p>${escape(next?.date || '')} <span class="barcode"></span></p>`;
  else if (kind === 'together') { const max = Math.max(1, ...stats.companion.map(p => p.value)); body = `<div class="number">${(stats.weeklyMs / 3600000).toLocaleString(undefined, { maximumFractionDigits: 1 })}<small>小时 / 本周</small></div><div class="bars">${stats.companion.map(p => `<span title="${p.value}"><i style="height:${p.value / max * 100}%"></i></span>`).join('')}</div><p>近七天有效陪伴</p>`; }
  else if (kind === 'wish') body = `<div class="number">${lifeBalance(data).toLocaleString()}<small>时光币</small></div><p>${escape(wish?.title || '一起期待，慢慢实现。')}</p><div class="track"><i style="width:${wish ? Math.max(0, Math.min(100, wish.points ? lifeBalance(data) / wish.points * 100 : 100)) : 0}%"></i></div>`;
  else if (kind === 'task') body = `<div class="number">${done}<small>/ ${tasks.length} 已完成</small></div>${tasks.slice(0, 3).map(t => `<p>${livingTaskDone(t, stats.date) ? '✓' : '○'} ${escape(t.title)}</p>`).join('') || '<p>今天想完成什么？</p>'}`;
  else body = `<div class="pair"><div><strong>${days ?? '—'}</strong><p>天相伴</p></div><div><strong>${lifeBalance(data)}</strong><p>时光币</p></div><div><strong>${done}/${tasks.length}</strong><p>今日事项</p></div></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;font-family:-apple-system,BlinkMacSystemFont,sans-serif}body{background:${dark ? '#233b30' : '#e5efe8'};color:${dark ? '#e4eee6' : '#315e56'};padding:18px;border-radius:22px;overflow:hidden}header{font-size:10px;letter-spacing:.12em;opacity:.7;margin-bottom:10px}h1{font-size:18px;font-weight:500;margin:0 0 12px}.number{font-size:35px;line-height:1.2;font-weight:500;font-variant-numeric:tabular-nums}small{font-size:11px;font-weight:400;margin-left:6px;opacity:.7}p{font-size:11px;margin:8px 0;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.track{height:5px;border-radius:6px;background:#b7cfc24d;overflow:hidden;margin:11px 0}.track i{display:block;height:100%;background:#7ba88f}.tear{border-top:1px dashed #8aa895;margin:12px 0}.barcode{display:inline-block;float:right;width:65px;height:16px;background:repeating-linear-gradient(90deg,currentColor 0 1px,transparent 1px 3px,currentColor 3px 5px,transparent 5px 7px);opacity:.5}.bars{height:35px;display:flex;gap:10px;margin-top:12px}.bars span{position:relative;flex:1;background:#b7cfc24d;border-radius:15px;overflow:hidden}.bars i{position:absolute;bottom:0;width:100%;background:#7ba88f;border-radius:15px}.pair{display:flex;justify-content:space-between;gap:10px}.pair strong{font-size:26px;font-weight:500}footer{font-size:8px;opacity:.5;margin-top:10px}</style></head><body><header>THE ART OF LIVING</header><h1>${LIVING_NATIVE_WIDGETS[kind]}</h1>${body}<footer>更新于 ${escape(new Date(now).toLocaleString())} · 记录快照</footer></body></html>`;
}

export function syncLivingNativeWidgets(data = loadLiving(), includePaused = false) {
  if (!hasWidgetBridge()) return false;
  let ok = true;
  const kinds = new Set(data.settings.nativeWidgets || []);
  if (includePaused) for (const key of Object.keys(LIVING_NATIVE_WIDGETS)) {
    if (loadWidgetProfiles().some(profile => profile.id === 'living_v2_' + key)) kinds.add(key);
  }
  for (const kind of kinds) {
    if (!Object.hasOwn(LIVING_NATIVE_WIDGETS, kind)) continue;
    const key = kind as NativeLivingKind, id = `living_v2_${key}`, html = renderLivingNativeWidget(data, key);
    const existing = loadWidgetProfiles().find(p => p.id === id);
    // Keep the established profile collection so the existing native selector/scheduler can maintain it.
    if (existing?.template !== html) saveWidgetProfile({ id, name: `生活 · ${LIVING_NATIVE_WIDGETS[key]}`, characterId: '', template: html, customCss: '', widthDp: 320, heightDp: key === 'collection' ? 170 : 220, scale: 2, createdAt: existing?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() });
    ok = pushWidgetProfileHtml(id, html, { widthDp: 320, heightDp: key === 'collection' ? 170 : 220, scale: 2 }) && ok;
  }
  syncWidgetProfileCatalog();
  return ok;
}
export function pinLivingNativeWidget(kind: NativeLivingKind) {
  if(!Object.hasOwn(LIVING_NATIVE_WIDGETS,kind))throw Error('未知生活组件类型');
  if (!hasWidgetBridge()) throw Error('当前环境没有安卓桌面组件通道；F内桌面组件可从组件管理中添加。');
  changeLiving(d => { d.settings.nativeWidgets = [...new Set([...(d.settings.nativeWidgets || []), kind])]; });
  if (!syncLivingNativeWidgets()) throw Error('组件内容未送达，请检查安卓壳版本；未修改已有组件。');
  if (!requestPinWidgetProfile(`living_v2_${kind}`)) throw Error('当前启动器未接受添加请求，可在系统小组件列表里选择“生活”组件。');
}
