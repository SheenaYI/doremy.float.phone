'use client';
import { memo, useMemo, useEffect, useState } from 'react';
import { loadCharacters } from '@/lib/character-storage';
import { loadVnSprites, findSpriteAsset, VN_ASSETS_UPDATED_EVENT } from '@/lib/vn-asset-storage';
import { getWorldLook, WORLD_EVENT } from '@/lib/world-storage';
import type { VnFrame } from '@/lib/vn-types';
import { WorldAsset } from './world-ui';
import styles from './world.module.css';
export const WorldCast = memo(function WorldCast({ ids, frames, index }: {
    ids: string[];
    frames: VnFrame[];
    index: number;
}) {
    const [revision, bump] = useState(0);
    useEffect(() => { const update = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.kind === 'look' && d.characterIds?.some((id: string) => ids.includes(id)))
        bump(n => n + 1); }; window.addEventListener(WORLD_EVENT, update); return () => window.removeEventListener(WORLD_EVENT, update); }, [ids]);
    useEffect(() => { const update = () => bump(n => n + 1); window.addEventListener(VN_ASSETS_UPDATED_EVENT, update); return () => window.removeEventListener(VN_ASSETS_UPDATED_EVENT, update); }, []);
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
    return <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }} aria-hidden="true">
        {looks.map(({ id, look, sprites }, i) => {
            const defaultSprite = sprites.find(sprite => sprite.id === look.spriteId) || sprites[0];
            const sprite = findSpriteAsset(sprites, latest[id] || '', id) || defaultSprite;
            if (!sprite) return null;

            // Expressions can override the default portrait's placement one axis at a time.
            const x = sprite.layout?.x ?? defaultSprite?.layout?.x ?? look.x;
            const y = sprite.layout?.y ?? defaultSprite?.layout?.y ?? look.y;
            const scale = sprite.layout?.scale ?? defaultSprite?.layout?.scale ?? look.scale;
            const count = ids.length;
            const solo = count === 1;
            return <div key={id} style={{
                position: 'absolute', height: '100%', bottom: 0,
                width: solo ? '100%' : `${Math.max(34, 90 / Math.min(4, count))}%`,
                left: solo ? '0%' : `${(i + 1) / (count + 1) * 100}%`,
                transform: `translate(${x - (solo ? 50 : 100)}%, ${y - 100}%) scale(${scale / 100})`,
                transformOrigin: 'center bottom',
            }}>
                <WorldAsset id={sprite.assetId} className={styles.meetingSprite} contain priority/>
            </div>;
        })}
    </div>;
});
