import { isLivingQuiet } from './living-reminders';
import { loadBindingConfig, loadVoiceConfigs, resolveBinding } from './settings-storage';
import { changeLiving, loadLiving, lifeId, settleLife, type LifeSession } from './living-store';
import { generateCustomAppText } from './custom-app-host-api';
import type { InstalledCustomApp } from './custom-app-types';
import { addChatContact, createOrGetSession, hydrateChatStorage, loadChatMessages, pushChatMessage, updateChatMessage } from './chat-storage';
import { loadVnScenes } from './vn-asset-storage';
import { getThemeAssetDataUrl } from './theme-storage';
import { resolveVoiceConfig, synthesizeSpeech } from './tts-service';
import { storeMediaBlob } from './media-cache-storage';
import { canSendShellNotification, sendShellNotification } from './shell-notify';
import { loadCharacters } from './character-storage';
const app: InstalledCustomApp = { id: 'float.living', name: '生活', version: '1.0.0', entryHtml: '', permissions: ['ai.generate'], manifest: { id: 'float.living', name: '生活', version: '1.0.0', sdkVersion: '1.0', entry: 'index.html', permissions: ['ai.generate'] }, assets: {}, installedAt: '', updatedAt: '' };
const busy = new Set<string>();
const controllers=new Map<string,AbortController>();
export function cancelLifeReply(id:string){controllers.get(id)?.abort();}
export function shouldLifeVoice(s: LifeSession) {
    const every = Math.max(1, Math.min(20, Math.floor(s.voiceEvery || 1)));
    return s.voice && (s.messages.filter(m => m.role === 'assistant').length + 1) % every === 0;
}
async function lifeVisionImage(id: string) { const url = await getThemeAssetDataUrl(id); if (!url)
    return undefined; if (url.length < 1900000)
    return url; return new Promise<string | undefined>(resolve => { const img = new Image(); img.onload = () => { const canvas = document.createElement('canvas'), scale = Math.min(1, 1024 / img.naturalWidth, 1024 / img.naturalHeight); canvas.width = Math.round(img.naturalWidth * scale); canvas.height = Math.round(img.naturalHeight * scale); const ctx = canvas.getContext('2d'); if (!ctx) {
    resolve(undefined);
    return;
} ctx.drawImage(img, 0, 0, canvas.width, canvas.height); resolve(canvas.toDataURL('image/jpeg', .72)); }; img.onerror = () => resolve(undefined); img.src = url; }); }
export async function lifeAI(characterId: string, instruction: string, session?: LifeSession, purpose = 'text', signal?: AbortSignal) { const messages = await Promise.all((session?.messages || []).slice(-20).map(async (m) => ({ role: m.role, content: m.text, image: m.image ? await lifeVisionImage(m.image) : undefined }))); const result = await generateCustomAppText(purpose === 'summary' ? { ...app, id: 'float.living.summary' } : app, { characterId, tools: false, messages, instruction: `日常生活陪伴：保持角色设定，不替用户行动、不宣称未发生的事，不用积分交换情感。不读取或推断健康资料。${instruction}` }, {signal}); return result.text; }
async function syncLifeInternal(id: string) { await hydrateChatStorage(); const s = loadLiving().sessions.find(s => s.id === id); if (!s || s.sync === 'none')
    return; addChatContact(s.characterId); const chat = createOrGetSession(s.characterId), existing = new Set(loadChatMessages(chat.id).map(m => m.livingSyncKey)); const records = s.sync === 'full' ? s.messages : s.status === 'ended' ? [{ id: 'summary', role: 'assistant' as const, text: s.summary || `陪伴记录：${s.theme}，有效时长${Math.floor(s.elapsed / 60000)}分钟。`, at: new Date(s.end!).toISOString() }] : []; for (const m of records) {
    const key = `living:${id}:${m.id}`;
    if (existing.has(key)) {
        if (m.id === 'summary') {
            const prior = loadChatMessages(chat.id).find(x => x.livingSyncKey === key);
            if (prior)
                updateChatMessage(prior.id, { content: m.text + `\n【生活记录 ${id}】` });
        }
        continue;
    }
    pushChatMessage({ livingSyncKey: key, origin: "custom_app", sessionId: chat.id, role: m.role, content: m.text + (m.id === 'summary' ? `\n【生活记录 ${id}】` : ''), createdAt: m.at, ...('audio' in m && m.audio ? { mediaType: 'audio' as const, mediaUrl: String(m.audio) } : {}), ...('image' in m && m.image ? { mediaType: 'image' as const, mediaData: { label: m.text, livingImageAssetId: String(m.image) } } : {}), status: 'sent' });
} }
export async function replyLife(id: string) { if (busy.has(id))
    return; busy.add(id); const controller=new AbortController();controllers.set(id,controller);const timeout=setTimeout(()=>controller.abort(),120000); try {
    const s = loadLiving().sessions.find(s => s.id === id);
    if (!s || s.status !== 'active')
        return;
    changeLiving(d => { const x = d.sessions.find(x => x.id === id)!; x.nextAt = Date.now() + x.interval * 60000; x.error = undefined; });
    let text = await lifeAI(s.characterId, `你正在陪伴用户做${s.userTask}，你自己在做${s.roleTask}。主题${s.theme}。根据最近互动说一两句话，安静自然。可以用JSON {"text":"对白","sceneImage":"可选已有场景名"}，可选图片：${JSON.stringify(loadVnScenes(s.characterId).map(x => x.name))}。`, s, 'text', controller.signal);if(controller.signal.aborted)throw Error('回应已停止，原始记录保留');
    let image: string | undefined;
    try {
        const parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
        if (typeof parsed.text === 'string') {
            text = parsed.text;
            image = loadVnScenes(s.characterId).find(x => x.name === parsed.sceneImage)?.assetId;
        }
    }
    catch { }
    let audio: string | undefined;
    if (shouldLifeVoice(s)) {
        const voiceId = resolveBinding(loadBindingConfig(), s.characterId, 'custom_app:float.living').voiceConfigId;
        const config = loadVoiceConfigs().find(item => item.id === voiceId) ?? resolveVoiceConfig(s.characterId, 'chat');
        if (config) {
            try {
                const blob = await synthesizeSpeech(text, config);
                if (blob)
                    audio = await storeMediaBlob(blob, blob.type || 'audio/mpeg', 'audio');
            }
            catch { }
        }
    }
    if(controller.signal.aborted)throw Error('回应已停止，原始记录保留');
    changeLiving(d => { const x = d.sessions.find(x => x.id === id); if (x)
        x.messages.push({ id: lifeId(), role: 'assistant', text, audio, image, at: new Date().toISOString() }); });
    await syncLife(id);
    const settings=loadLiving().settings;
    const time=new Date().toTimeString().slice(0,5);
    if (document.visibilityState !== 'visible' && settings.reminders && !isLivingQuiet(settings,time)) {
        const character = loadCharacters().find(c => c.id === s.characterId);
        if (settings.privateNotificationPreview) sendShellNotification('共度此刻', '你有一条陪伴消息');
        else sendShellNotification(character?.name || '共度此刻', text, character?.avatar);
    }
}
catch (e) {
    changeLiving(d => { const s = d.sessions.find(s => s.id === id); if (s)
        s.error = e instanceof Error ? e.message : '陪伴消息生成失败，可手动重试'; });
}
finally {
    clearTimeout(timeout);controllers.delete(id);busy.delete(id);
} }
export async function finishLife(id: string) {
    cancelLifeReply(id); settleLife(id);
    try { await syncLife(id); }
    catch (e) { recordLifeError(id, e); }
    const s = loadLiving().sessions.find(s => s.id === id);
    if (s?.sync === 'summary' && !s.summary) void summarizeLife(id).catch(e => recordLifeError(id, e));
}
function recordLifeError(id: string, error: unknown) { changeLiving(d => { const s = d.sessions.find(s => s.id === id); if (s) s.error = error instanceof Error ? error.message : '同步或回顾失败，可在历史页重试；原始记录与结算已保留'; }); }
async function summarizeLifeInternal(id:string){const s=loadLiving().sessions.find(s=>s.id===id);if(!s)return;const transcript=s.messages.map(m=>`${m.at} ${m.role}: ${m.text}${m.image?' [附图]':''}${m.audio?' [附原音，未转写]':''}`).join('\n');const chunks:string[]=[];for(let i=0;i<transcript.length;i+=6000)chunks.push(transcript.slice(i,i+6000));const summaries:string[]=[];for(const part of chunks.length?chunks:['本次没有互动消息，仅静默陪伴'])summaries.push(await lifeAI(s.characterId,`只根据以下本次陪伴记录写简短回顾，不编造图片或原音内容。主题：${s.theme}。有效时长${Math.floor(s.elapsed/60000)}分钟。\n${part}`,undefined,'summary'));const text=summaries.length===1?summaries[0]:await lifeAI(s.characterId,`将以下分段回顾合并为一段完整、去重的陪伴总结，不新增事实：\n${summaries.join('\n')}`,undefined,'summary');changeLiving(d=>{const live=d.sessions.find(s=>s.id===id);if(live)live.summary=text;});await syncLife(id);}
export function lifeIsBusy(id: string) { return busy.has(id); }
// Explicit foreground reminders: do not pretend that a suspended WebView keeps running.
export async function enableLivingReminders() { if (typeof Notification === 'undefined')
    { if (canSendShellNotification()) { changeLiving(d => { d.settings.reminders = true; }); return; } throw Error('当前环境不支持通知通道'); } const permission = canSendShellNotification() ? 'granted' : await Notification.requestPermission(); if (permission !== 'granted')
    throw Error('通知权限未开启'); changeLiving(d => { d.settings.reminders = true; }); }
const syncJobs = new Map<string, Promise<void>>();
export function syncLife(id: string): Promise<void> { const running = syncJobs.get(id); if (running)
    return running; const job = syncLifeInternal(id).finally(() => syncJobs.delete(id)); syncJobs.set(id, job); return job; }

const summaryJobs=new Map<string,Promise<void>>();
export function summarizeLife(id:string):Promise<void>{const prior=summaryJobs.get(id);if(prior)return prior;const job=summarizeLifeInternal(id).finally(()=>summaryJobs.delete(id));summaryJobs.set(id,job);return job;}
