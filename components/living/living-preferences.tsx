'use client';
import { loadBindingConfig, loadImageGenerationSettings, loadVoiceConfigs, saveBindingConfig } from '@/lib/settings-storage';
import type { LifeData } from '@/lib/living-store';

export const livingCalendarKinds = {
  task: '事项', goal: '目标', medicine: '用药', anniversary: '纪念日', wish: '心愿', together: '共度', focus: '专注', calendar: '日历', period: '生理期',
} as const;
export const defaultCalendarColor = '#729e8b';
export const reminderKinds = ['task', 'medicine', 'anniversary', 'period'] as const;

export function LivingPreferences({ settings, patch, onPrivacy, section }: { section?:'calendar'|'notices'|'privacy'|'api'; settings: LifeData['settings']; patch: (value: Partial<LifeData['settings']>) => void; onPrivacy: (enable: boolean) => void }) {
  const binding = loadBindingConfig();
  const app = 'custom_app:float.living';
  const slot = binding.appDefaults?.[app] || {};
  const image = loadImageGenerationSettings();
  const images = [
    ...(image.openaiPresets ?? []).map(preset => ({ id: 'openai:' + preset.id, name: preset.name })),
    ...(image.novelai?.presets ?? []).map(preset => ({ id: 'novelai:' + preset.id, name: preset.name })),
  ];
  const updateBinding = (key: 'voiceConfigId' | 'imageConfigId', value: string) => {
    const latest = loadBindingConfig();
    saveBindingConfig({ ...latest, appDefaults: { ...latest.appDefaults, [app]: { ...latest.appDefaults?.[app], [key]: value || undefined } } });
  };
  return <>
    {(!section||section==='calendar')&&<details open={section==='calendar'||undefined}><summary>日历显示与颜色</summary>
      {Object.entries(livingCalendarKinds).map(([kind, label]) => <div key={kind}>
        <label><input type="checkbox" checked={!settings.hiddenCalendarKinds?.includes(kind)} onChange={event => {
          const hidden = settings.hiddenCalendarKinds ?? [];
          patch({ hiddenCalendarKinds: event.target.checked ? hidden.filter(item => item !== kind) : [...hidden, kind] });
        }}/>{label}</label>
        <label>{label}标记颜色<input type="color" value={settings.calendarColors?.[kind] ?? defaultCalendarColor} onChange={event => patch({ calendarColors: { ...settings.calendarColors, [kind]: event.target.value } })}/></label>
      </div>)}
    </details>}
    {(!section||section==='notices')&&<details open={section==='notices'||undefined}><summary>提醒时间与类别</summary>
      <label>默认提醒时间<input type="time" value={settings.reminderTime ?? '00:00'} onChange={event => patch({ reminderTime: event.target.value || '09:00' })}/></label>
      {reminderKinds.map(kind => <label key={kind}><input type="checkbox" checked={(settings.reminderKinds ?? ['task', 'medicine', 'anniversary']).includes(kind)} onChange={event => {
        const enabled = settings.reminderKinds ?? ['task', 'medicine', 'anniversary'];
        patch({ reminderKinds: event.target.checked ? [...enabled, kind] : enabled.filter(item => item !== kind) });
      }}/>{livingCalendarKinds[kind]}</label>)}
    </details>}
    {(!section||section==='privacy')&&<label><input type="checkbox" checked={!!settings.privateKeepsakes} onChange={event => onPrivacy(event.target.checked)}/>纪念日和礼物馆使用 F 锁屏密码</label>}
    {(!section||section==='api')&&<><label>陪伴语音方案<select defaultValue={slot.voiceConfigId || ''} onChange={event => updateBinding('voiceConfigId', event.target.value)}><option value="">沿用角色语音方案</option>{loadVoiceConfigs().map(config => <option key={config.id} value={config.id}>{config.name}</option>)}</select></label>
    <label>生活生图方案<select defaultValue={slot.imageConfigId || ''} onChange={event => updateBinding('imageConfigId', event.target.value)}><option value="">沿用角色与系统生图方案</option>{images.map(config => <option key={config.id} value={config.id}>{config.name}</option>)}</select></label>
    </>}
  </>;
}
