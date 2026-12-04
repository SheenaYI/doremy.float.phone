import { getMemoryEntryById, saveMemoryEntry } from './memory-storage';
import { loadLiving } from './living-store';

/** The user reviews the exact text before it is shared with the session's role. */
export async function saveLivingMemory(sessionId: string, text: string) {
  const session = loadLiving().sessions.find(item => item.id === sessionId);
  if (!session || session.status !== 'ended') throw Error('只能将已结束的陪伴存入记忆');
  const content = text.trim();
  if (!content || content.length > 6000) throw Error('请填写 1 至 6000 字的记忆');
  const id = 'living:' + session.id;
  const existing = await getMemoryEntryById(id);
  const now = new Date().toISOString();
  await saveMemoryEntry({
    ...existing, id, characterId: session.characterId, sourceApp: 'chat', type: 'long_term', room: 'living',
    content, importance: existing?.importance ?? .6, createdAt: existing?.createdAt ?? now, updatedAt: now,
    embedding: undefined, metadata: { ...existing?.metadata, livingSessionId: session.id },
  });
  if (!(await getMemoryEntryById(id))) throw Error('记忆暂未保存，请重试');
}
