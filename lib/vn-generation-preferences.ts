import { kvGet, kvSet, registerKvMigration } from './kv-db';
const KEY = 'ai_phone_vn_generation_preferences_v1';
registerKvMigration(KEY);

export type VnGenerationPreferences = { style: string; minWords: number; maxWords: number; customPrompt: string; perspective?: "second" | "third" | "name"; entries?: { id:string; name:string; content:string; enabled:boolean }[] };
export function loadVnGenerationPreferences(characterId: string, sessionId?: string): VnGenerationPreferences {
  try { return { style: '', minWords: 0, maxWords: 0, customPrompt: '', ...(() => { const all=JSON.parse(kvGet(KEY)||'{}');return all[sessionId?`session:${sessionId}`:characterId] ?? all[characterId] ?? {}; })() }; }
  catch { return { style: '', minWords: 0, maxWords: 0, customPrompt: '' }; }
}
export function saveVnGenerationPreferences(characterId: string, prefs: VnGenerationPreferences, sessionId?: string): void {
  let all: Record<string, VnGenerationPreferences> = {};
  try { all = JSON.parse(kvGet(KEY) || '{}'); } catch {}
  kvSet(KEY, JSON.stringify({ ...all, [sessionId?`session:${sessionId}`:characterId]: prefs }));
}
export function buildVnGenerationInstruction(characterId: string, sessionId?: string): string {
  const p = loadVnGenerationPreferences(characterId, sessionId);
  return [p.style && `文风：${p.style}`, (p.minWords || p.maxWords) && `本轮正文目标字数：${p.minWords || '不限下限'}至${p.maxWords || '不限上限'}字。`, p.customPrompt, p.perspective && `用户人称：${p.perspective === "third" ? "第三人称" : p.perspective === "name" ? "使用用户姓名" : "第二人称"}`, ...(p.entries||[]).filter(e=>e.enabled).map(e=>`${e.name}：${e.content}`)]
    .filter(Boolean).join('\n');
}
