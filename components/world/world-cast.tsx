'use client';
import { memo, useMemo, useEffect, useState } from 'react';
import { loadCharacters } from '@/lib/character-storage';
import { loadVnSprites } from '@/lib/vn-asset-storage';
import { getWorldLook, WORLD_EVENT } from '@/lib/world-storage';
import type { VnFrame } from '@/lib/vn-types';
import { WorldAsset } from './world-ui';
export const WorldCast = memo(function WorldCast({ ids, frames, index }: {
    ids: string[];
    frames: VnFrame[];
    index: number;
}) {
    const [revision, bump] = useState(0);
    useEffect(() => { const update = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.kind === 'look' && d.characterIds?.some((id: string) => ids.includes(id)))
        bump(n => n + 1); }; window.addEventListener(WORLD_EVENT, update); return () => window.removeEventListener(WORLD_EVENT, update); }, [ids]);
    const characters = useMemo(loadCharacters, []);
    const looks = useMemo(() => ids.map(id => ({ id, look: getWorldLook(id), sprites: loadVnSprites(id), name: characters.find(c => c.id === id)?.name })), [ids, characters, revision]);
    const latest = useMemo(() => { const result: Record<string, string> = {}; for (let i = Math.min(index, frames.length - 1); i >= 0; i--) {
        const f = frames[i];
        if (!f.sprite)
            continue;
        const owner = ids.includes(f.actorId || '') ? f.actorId : looks.find(c => c.name === f.speaker)?.id || (ids.length === 1 ? ids[0] : undefined);
        if (owner && !result[owner])
            result[owner] = f.sprite;
        if (Object.keys(result).length === ids.length)
            break;
    } return result; }, [ids, looks, frames, index]);
    return <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }} aria-hidden="true">{looks.map(({ id, look, sprites }, i) => { const sprite = sprites.find(s => s.key === latest[id]) || sprites.find(s => s.id === look.spriteId) || sprites[0]; if (!sprite)
        return null; const n = ids.length; return <div key={id} style={{ position: 'absolute', height: '100%', width: n === 1 ? '100%' : `${Math.max(34, 90 / Math.min(4, n))}%`, left: n === 1 ? '0%' : `${(i + 1) / (n + 1) * 100}%`, bottom: 0, transform: n === 1 ? `translate(${look.x - 50}%,${look.y - 100}%) scale(${look.scale / 100})` : `translate(-50%,${look.y - 100}%) scale(${look.scale / 100})`, transformOrigin: '50% 100%' }}><WorldAsset id={sprite.assetId} contain priority/></div>; })}</div>;
});
