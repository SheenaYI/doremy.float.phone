import { generateCustomAppText } from './custom-app-host-api';
import type { InstalledCustomApp } from './custom-app-types';
import { changeHealth, healthData, healthLabels, healthSnapshot, validatePlan } from './health-store';
import { lifeId, today, type LifeData } from './living-store';
import type { CoachMessage, TrainingPlan } from './health-types';
import { loadBindingConfig, loadVoiceConfigs, resolveBinding } from './settings-storage';
import { resolveVoiceConfig, synthesizeSpeech } from './tts-service';

const app: InstalledCustomApp = {
  id: 'float.health', name: '运动健康', version: '1.0.0', entryHtml: '', permissions: ['ai.generate'],
  manifest: { id: 'float.health', name: '运动健康', version: '1.0.0', sdkVersion: '1.0', entry: 'index.html', permissions: ['ai.generate'] },
  assets: {}, installedAt: '', updatedAt: '',
};
const coachingStyles = {
  gentle: '语气温柔，等对方准备好再行动。',
  balanced: '语气体贴，直接给出一两项可以做的事。',
  strict: '明确跟进用户自己选择的约定；无记录表示未知，尊重休息，不责备。',
};
const jobs = new Map<string, AbortController>();

export function cancelCoach(characterId: string) {
  jobs.get(characterId)?.abort();
}

export async function askCoach(characterId: string, mode: 'chat' | 'plan' | 'observation' | 'check-in' = 'chat', eventPrompt?: string) {
  if (!characterId) throw Error('请先选择私教角色');
  if (jobs.has(characterId)) throw Error('还有一条回复正在生成');
  const data = healthData();
  const rows = healthSnapshot(data, characterId);
  if (mode === 'observation' && !rows.length) throw Error('先授权一项今天已有记录的数据');
  const controller = new AbortController();
  jobs.set(characterId, controller);
  try {
    if (mode === 'check-in' && (!data.settings.proactiveSince || data.settings.paused)) return;
    const prompt = [
      '你是用户选择的角色，也是陪练搭档。用角色口吻，依据已记录数据回答。缺失信息保持未知。不要诊断、开药或要求带痛训练。',
      coachingStyles[data.settings.supervision],
      rows.length ? '用户已授权的今日记录摘要：' + rows.map(row => `${healthLabels[row.kind]}：${row.value}`).join('；') : '没有获授权的今日记录。',
      mode === 'check-in' ? '这是用户主动开启的定期关心。按这个事件写一至两句短消息：' + eventPrompt
        : mode === 'observation' ? '用两句自然的话写今日身体观察。只回复观察正文。'
        : mode === 'plan' ? `请直接输出 JSON，字段格式 {"text":"给用户的说明","plan":{"title":"计划标题","date":"${today()}","exercises":[{"name":"动作","sets":3,"reps":"8–10"}]}}。日期可按用户要求，组数填整数，次数用字符串。不了解目标、器械或时长时可只写 text 追问。任何计划都是待确认草稿。`
        : '回复简短自然。用户明确要求安排训练时可用 JSON 返回 text 与 plan，计划字段为 title、date（YYYY-MM-DD）、exercises（每项 name、整数 sets、数字或数字范围字符串 reps）。',
    ].join('\n');
    const result = await generateCustomAppText(app, {
      characterId, tools: false, instruction: prompt,
      messages: mode === 'observation' || mode === 'check-in' ? [] : (data.threads[characterId] || []).filter(m => !data.contextSince?.[characterId] || m.at > data.contextSince[characterId]).slice(-16).map(m => ({ role: m.role, content: m.text })),
    }, { signal: controller.signal });
    if (controller.signal.aborted) return;
    let text = result.text.trim();
    let plan: TrainingPlan | undefined;
    if ((mode === 'chat' || mode === 'plan') && (mode === 'plan' || /(?:^\s*\{|^```)/.test(text))) {
      try {
        const start = text.indexOf('{'), end = text.lastIndexOf('}');
        const payload = JSON.parse(text.slice(start, end + 1));
        text = typeof payload.text === 'string' ? payload.text.trim() : '';
        if (payload.plan) {
          try { plan = validatePlan(payload.plan); }
          catch { text = [text, '计划草稿的动作、组数或次数格式有误，请让私教重新整理。'].filter(Boolean).join('\n'); }
        }
      } catch { /* Providers may reply in natural language to ask for more information. */ }
    }
    if (!text && !plan) throw Error('角色没有返回可显示的内容，请重试');
    changeHealth(current => {
      if (mode === 'check-in' && (!current.settings.proactiveSince || current.settings.paused)) return;
      const latestGrants = current.settings.grants[characterId] || [];
      if (rows.some(row => !latestGrants.includes(row.kind))) throw Error('授权已变更，请重新询问');
      const at = new Date().toISOString();
      if (rows.length) current.readAt[characterId] = at;
      if (mode === 'observation') current.observations[characterId] = { text, at };
      else {
        const message: CoachMessage = { id: lifeId(), role: 'assistant', text: text || '训练计划草稿', at, plan };
        current.threads[characterId] = [...(current.threads[characterId] || []), message];
      }
    });
  } finally {
    jobs.delete(characterId);
  }
}

export async function speakCoach(characterId: string, text: string, signal?: AbortSignal) {
  const binding = resolveBinding(loadBindingConfig(), characterId, 'custom_app:float.health');
  const voice = loadVoiceConfigs().find(item => item.id === binding.voiceConfigId) ?? resolveVoiceConfig(characterId, 'chat');
  if (!voice) throw Error('请在系统设置中配置角色语音');
  const blob = await synthesizeSpeech(text, voice);
  if (!blob || signal?.aborted) return;
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  const cleanup = () => { audio.pause(); URL.revokeObjectURL(url); signal?.removeEventListener('abort', cleanup); };
  audio.addEventListener('ended', cleanup, { once: true });
  audio.addEventListener('error', cleanup, { once: true });
  signal?.addEventListener('abort', cleanup, { once: true });
  try { await audio.play(); } catch (error) { cleanup(); throw error; }
}

/** Voluntary check-ins use facts from the same permission-gated local records. */
export async function coachCheckIn(life: LifeData, day: string, time: string, now = Date.now()) {
  const data = life.health;
  if (!data?.settings.proactiveSince || data.settings.paused) return false;
  const characterId = data.settings.characterId || life.settings.characterId;
  const grants = data.settings.grants[characterId] ?? [];
  if (!characterId || !grants.length || jobs.has(characterId)) return false;

  const previous = data.proactive?.[characterId];
  const cadence = { gentle: 90, balanced: 45, strict: 20 }[data.settings.supervision] * 60000;
  if (previous && now - previous.sentAt < cadence) return false;

  const from = Math.max(Date.parse(data.settings.proactiveSince), new Date(day + 'T00:00:00').getTime());
  const session = data.session?.date === day ? data.session : undefined;
  const sleep = data.records.find(record => record.kind === 'sleep' && record.date === day && Date.parse(record.updatedAt) >= from);
  const last = data.logs.slice().reverse().find(log => log.source === 'session' && log.date === day && Date.parse(log.updatedAt) >= from);
  const events: { key: string; instruction: string }[] = [];
  if (grants.includes('training')) {
    if (last) events.push({ key: 'finish:' + last.id, instruction: '用户结束了一次计时训练。认可记录和休息，提醒按自己的感受决定之后安排。' });
    if (session?.restUntil && session.restUntil > now && session.start >= from) events.push({ key: 'rest:' + session.id, instruction: '训练处于组间休息，简单关心，避免要求加量。' });
    if (session && session.start >= from && now - session.start < 10 * 60000) events.push({ key: 'start:' + session.id, instruction: '用户开始了一次训练，简单陪伴，提醒留意感受。' });
    if (time >= (life.settings.reminderTime || '18:00') && data.plans.some(plan => plan.date === day) && !data.logs.some(log => log.date === day)) {
      events.push({ key: 'plan:' + day, instruction: '今天有一个训练安排。可以邀请用户查看或调整，不断定训练未完成。' });
    }
  }
  if (sleep && grants.includes('sleep')) events.push({ key: 'sleep:' + day, instruction: '用户今天填写了睡眠记录。基于授权摘要轻声问候，避免诊断和推断睡眠分期。' });
  if (grants.includes('period') && time >= (life.settings.reminderTime || '18:00')) {
    const { dayOffset, periodStatus } = await import('./health-store');
    if (periodStatus(day).todayState?.type === 'predicted_period' && periodStatus(dayOffset(day, -1)).todayState?.type !== 'predicted_period') {
      events.push({ key: 'period:' + day, instruction: '这是预计经期开始的日期。明确只是预测，提供中性的日常关心。' });
    }
  }
  const event = events.find(item => !previous?.keys.includes(item.key));
  if (!event || jobs.has(characterId)) return false;

  let claimed = false;
  changeHealth(current => {
    const latest = current.proactive?.[characterId];
    if (!current.settings.proactiveSince || current.settings.paused || (latest && (latest.keys.includes(event.key) || now - latest.sentAt < cadence))) return;
    current.proactive ??= {};
    current.proactive[characterId] = { sentAt: now, keys: [...(latest?.keys ?? []), event.key].slice(-50) };
    claimed = true;
  });
  if (!claimed) return false;
  await askCoach(characterId, 'check-in', event.instruction);
  return true;
}
