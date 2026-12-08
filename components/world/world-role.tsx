'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Hand, ImagePlus, MessageCircle, RefreshCw, Settings2, UserRound, Volume2, VolumeX, X } from 'lucide-react';
import { loadCharacters } from '@/lib/character-storage';
import { loadVnScenes, loadVnSprites, findSpriteAsset } from '@/lib/vn-asset-storage';
import { getThemeAssetDataUrl } from '@/lib/theme-storage';
import { getWorldLook, getWorldPortraitLayout, getWorldRole, setWorldRole } from '@/lib/world-storage';
import { loadWorldTouchMask, decodeTouchCells, hitWorldTouch, touchImagePoint } from '@/lib/world-touch';
import { resolveVoiceConfig, synthesizeSpeech, playAudioBlobViaMediaElement } from '@/lib/tts-service';
import type { WorldDefinition } from '@/lib/world-types';
import { WorldAsset, WorldHeader, WorldNotice, useWorldData } from './world-ui';
import type { WorldImageRequest } from './world-image-composer';
import styles from './world.module.css';
type Reaction = {
    action: string;
    line: string;
    mood: string;
    spriteId?: string;
    audio?: Blob;
};
export function WorldRole({ characterId, world, onBack, onSettings, onImage, onMeet, onLegacy, onTouchEdit }: {
    characterId: string;
    world?: WorldDefinition;
    onBack: () => void;
    onSettings: () => void;
    onImage: (r: WorldImageRequest) => void;
    onMeet: () => void;
    onLegacy: () => void;
    onTouchEdit: (spriteId: string, assetId: string) => void;
}) {
    const data = useWorldData();
    const character = useMemo(() => loadCharacters().find(c => c.id === characterId), [characterId]);
    const state = world ? getWorldRole(world.id, characterId) : { worldId: '', characterId, work: { text: '未记录' }, body: { text: '未记录' }, mood: { text: '未记录' }, version: 0 };
    const look = getWorldLook(characterId), sprites = useMemo(() => loadVnSprites(characterId), [characterId, data]), scenes = useMemo(() => loadVnScenes(characterId), [characterId, data]);
    const sprite = sprites.find(s => s.id === state.spriteId) || sprites.find(s => s.id === look.moodSprites[state.mood.text]) || findSpriteAsset(sprites, state.mood.text, characterId) || sprites.find(s => s.id === look.spriteId) || sprites[0];
    const portrait = sprite ? getWorldPortraitLayout(look, sprite) : look;
    const scene = scenes.find(s => s.id === (state.sceneId || look.sceneId));
    const stage = useRef<HTMLDivElement>(null), natural = useRef({ w: 1, h: 1 }), sample = useRef<CanvasRenderingContext2D | null>(null), alive = useRef(true), run = useRef(0), request = useRef<AbortController | null>(null), playback = useRef<{
        abort: () => void;
    } | null>(null);
    const cache = useRef(new Map<string, {
        at: number;
        result: Reaction;
    }>());
    const [reaction, setReaction] = useState<Reaction | null>(null), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [voice, setVoice] = useState(look.voice);
    const mask = useMemo(() => sprite ? loadWorldTouchMask(characterId, sprite.id) : null, [characterId, sprite?.id, data]);
    const cells = useMemo(() => mask ? decodeTouchCells(mask.rle, mask.cols * mask.rows) : null, [mask]);
    useEffect(() => { alive.current = true; return () => { alive.current = false; run.current++; request.current?.abort(); playback.current?.abort(); }; }, []);
    useEffect(() => { sample.current = null; let active = true; if (sprite)
        void getThemeAssetDataUrl(sprite.assetId).then(url => { if (!url)
            return; const img = new Image(); img.onload = () => { if (!active)
            return; natural.current = { w: img.naturalWidth, h: img.naturalHeight }; const canvas = document.createElement('canvas'); const scale = Math.min(1, 512 / img.naturalHeight, 512 / img.naturalWidth); canvas.width = Math.max(1, Math.round(img.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(img.naturalHeight * scale)); const ctx = canvas.getContext('2d', { willReadFrequently: true }); if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            sample.current = ctx;
        } }; img.src = url; }); return () => { active = false; }; }, [sprite?.assetId]);
    const audioJobs = useRef(new Map<string, Promise<Blob | null>>());
    const speak = async (result: Reaction, token: number) => { if (!voice)
        return; const config = resolveVoiceConfig(characterId, 'vn'); if (!config)
        return; try {
        const key = JSON.stringify([config, result.line]);
        let job = audioJobs.current.get(key);
        if (!result.audio && !job) {
            job = synthesizeSpeech(result.line, config);
            audioJobs.current.set(key, job);
            void job.finally(() => audioJobs.current.delete(key)).catch(() => { });
        }
        const blob = result.audio || await job;
        if (!blob || token !== run.current || !alive.current)
            return;
        result.audio = blob;
        playback.current?.abort();
        const audio = playAudioBlobViaMediaElement(blob);
        playback.current = audio;
        await audio.promise;
    }
    catch { /* Text remains available when audio is unavailable. */ } };
    const touch = async (e: React.MouseEvent) => {
        if (!world || !sprite || !stage.current || busy)
            return;
        const point = touchImagePoint(e.clientX, e.clientY, stage.current.getBoundingClientRect(), natural.current.w, natural.current.h);
        if (!point)
            return;
        const ctx = sample.current;
        if (!ctx)
            return;
        try {
            if (ctx.getImageData(Math.min(ctx.canvas.width - 1, Math.floor(point.x * ctx.canvas.width)), Math.min(ctx.canvas.height - 1, Math.floor(point.y * ctx.canvas.height)), 1, 1).data[3] <= 24)
                return;
        }
        catch {
            return;
        }
        const part = mask && cells ? hitWorldTouch(mask, cells, point.x, point.y) : '身体';
        if (!part)
            return;
        const before = getWorldRole(world.id, characterId), key = `${world.id}:${sprite.id}:${part}:${before.version}`, cached = cache.current.get(key), token = ++run.current;
        playback.current?.abort();
        setNotice('');
        if (cached && Date.now() - cached.at < look.cooldown * 1000) {
            setReaction(cached.result);
            void speak(cached.result, token);
            return;
        }
        setBusy(true);
        const abort = new AbortController();
        request.current = abort;
        try {
            const result = await (await import('@/lib/world-engine')).generateWorldTouch(world.id, characterId, part, abort.signal);
            if (!alive.current || token !== run.current)
                return;
            if (result.mood || result.spriteId)
                setWorldRole({ ...before, mood: { ...before.mood, text: result.mood || before.mood.text }, spriteId: result.spriteId || before.spriteId }, before.version);
            const after = getWorldRole(world.id, characterId);
            const nextKey = `${world.id}:${result.spriteId || sprite.id}:${part}:${after.version}`;
            if (cache.current.size >= 20)
                cache.current.delete(cache.current.keys().next().value!);
            cache.current.set(nextKey, { at: Date.now(), result });
            setReaction(result);
            void speak(result, token);
        }
        catch (error) {
            if (alive.current && !abort.signal.aborted)
                setNotice(error instanceof Error ? error.message : '暂时无法回应');
        }
        finally {
            if (alive.current && token === run.current)
                setBusy(false);
        }
    };
    return <section className={styles.page}><WorldHeader title={character?.name || '角色'} onBack={onBack}><button aria-label="角色设置" onClick={onSettings}><Settings2 size={20}/></button></WorldHeader>
    <div className={styles.roleStage}>
      {scene && <WorldAsset id={scene.assetId} alt={scene.name} className={styles.roleBackground} priority/>}
      {sprite ? <div ref={stage} className={styles.rolePortrait} style={{ transform: `translate(${portrait.x - 50}%,${portrait.y - 100}%) scale(${portrait.scale / 100})` }} onClick={e => void touch(e)} role="button" tabIndex={0} aria-label={`触摸${character?.name || '角色'}立绘，区域在角色设置中编辑`} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onTouchEdit(sprite.id, sprite.assetId);
    } }}><WorldAsset id={sprite.assetId} alt={character?.name} contain priority/></div> : <div className={styles.roleEmpty}><UserRound size={52} strokeWidth={1}/><p>在角色设置中选择或上传立绘</p></div>}
      <div className={styles.roleToolbar}><button aria-label="生成角色背景" onClick={() => onImage({ kind: 'scene', worldId: world?.id, characterId })}><ImagePlus size={19}/></button><button aria-label="编辑触摸区域" disabled={!sprite} onClick={() => sprite && onTouchEdit(sprite.id, sprite.assetId)}><Hand size={19}/></button><button aria-label={voice ? '关闭点触语音' : '开启点触语音'} aria-pressed={voice} onClick={() => { setVoice(v => !v); playback.current?.abort(); }}>{voice ? <Volume2 size={19}/> : <VolumeX size={19}/>}</button></div>
      {busy && <div className={styles.touchResponse} role="status">正在回应…</div>}
      {reaction && !busy && <div className={styles.touchResponse}><button aria-label="收起点触回应" onClick={() => setReaction(null)}><X size={15}/></button>{reaction.action && <small>{reaction.action}</small>}<p>{reaction.line}</p></div>}
    </div>
    <div className={styles.roleBottom}><div className={styles.roleIdentity}><h2>{character?.name}</h2><div><button onClick={onLegacy} aria-label="查看原漫卷章节"><BookOpen size={15}/></button><button disabled={busy || !world?.rootMapId} onClick={async () => { if (!world)
        return; setBusy(true); setNotice(''); const abort = new AbortController(); request.current = abort; try {
        await (await import('@/lib/world-engine')).refreshWorldRole(world.id, characterId, abort.signal);
    }
    catch (e) {
        if (alive.current)
            setNotice(e instanceof Error ? e.message : '更新失败');
    }
    finally {
        if (alive.current)
            setBusy(false);
    } }}><RefreshCw size={14}/>{busy ? '更新中' : '更新状态'}</button></div></div>
      <div className={styles.roleScores} aria-label="角色状态">
        {(['work', 'body', 'mood'] as const).map((key, index) => {
            const label = ['工作', '身体', '心情'][index];
            return <span key={key} title={state[key].text} aria-label={label + ' ' + (state[key].value ?? '未记录')}>{label} <b>{state[key].value ?? '—'}</b></span>;
        })}
      </div><WorldNotice text={notice}/>{!world && <p className={styles.hint}>先在设置中建立世界并加入角色，即可点触与见面。</p>}
      <button className={styles.meetButton} disabled={!world} onClick={onMeet}><MessageCircle size={19}/>见面</button>
    </div>
  </section>;
}
