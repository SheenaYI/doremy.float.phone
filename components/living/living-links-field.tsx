'use client';
import { useEffect, useState } from 'react';
import { hydrateChatStorage, loadChatSessions } from '@/lib/chat-storage';
import { loadAllTracks } from '@/lib/music-storage';
import { hydrateVnStorage, loadVnSessions } from '@/lib/vn-storage';
import { loadMemoArchive } from '@/lib/memo-archive-storage';
import { loadCharacters } from '@/lib/character-storage';
import type { LifeItem } from '@/lib/living-store';
import type { LivingLink } from '@/lib/living-links';

type Option = { link: LivingLink; title: string };
const labels: Record<LivingLink['kind'], string> = {
  gift: '礼物', chat: '角色聊天', song: '歌曲', chapter: '世界章节', memo: '手记', goal: '目标', task: '事项',
};
const key = (link: LivingLink) => JSON.stringify([link.kind, link.id, link.target]);

export function LivingLinksField({ items, item, onChange }: { items: LifeItem[]; item: Partial<LifeItem>; onChange: (link?: LivingLink) => void }) {
  const [external, setExternal] = useState<Option[]>([]);
  const [kind, setKind] = useState<LivingLink['kind']>(item.reference?.kind || 'gift');
  useEffect(() => {
    let mounted = true;
    void Promise.allSettled([
      hydrateChatStorage().then(() => {
        const characters = loadCharacters();
        return loadChatSessions().flatMap(session => {
          const character = characters.find(item => item.id === session.contactId);
          return !session.isGroup && character ? [{ link: { kind: 'chat' as const, id: session.id }, title: session.alias || character.name }] : [];
        });
      }),
      loadAllTracks().then(tracks => tracks.map(track => ({ link: { kind: 'song' as const, id: track.id }, title: [track.title, track.artist].filter(Boolean).join(' · ') }))),
      hydrateVnStorage().then(() => {
        const characters = loadCharacters();
        return loadVnSessions().flatMap(session => session.chapters.map(chapter => ({
          link: { kind: 'chapter' as const, id: session.id, target: chapter.id },
          title: [characters.find(c => c.id === session.characterId)?.name, chapter.title].filter(Boolean).join(' · '),
        })));
      }),
      loadMemoArchive({ type: 'user', id: 'local-user' }).then(({ notes }) => notes.map(note => ({ link: { kind: 'memo' as const, id: note.id }, title: note.title }))),
    ]).then(results => { if (mounted) setExternal(results.flatMap<Option>(result => result.status === 'fulfilled' ? result.value : [])); });
    return () => { mounted = false; };
  }, []);
  const internal = items.flatMap(({ id, kind, title }): Option[] => id !== item.id && (kind === 'gift' || kind === 'goal' || kind === 'task') ? [{ link: { id, kind }, title }] : []);
  const options = [...internal, ...external].filter(option => option.link.kind === kind);
  const value = item.reference?.kind === kind ? key(item.reference) : '';
  return <>
    <label>关联类型<select value={kind} onChange={event => setKind(event.target.value as LivingLink['kind'])}>{Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label>关联记录<select value={value} onChange={event => onChange(options.find(option => key(option.link) === event.target.value)?.link)}>
      <option value="">选择{labels[kind]}</option>
      {options.map(option => <option value={key(option.link)} key={key(option.link)}>{option.title}</option>)}
      {value && !options.some(option => key(option.link) === value) && <option value={value}>已关联 · 暂不可用</option>}
    </select></label>
    {item.reference && <button type="button" onClick={() => onChange(undefined)}>解除关联</button>}
  </>;
}
