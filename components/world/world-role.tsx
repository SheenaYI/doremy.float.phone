'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Briefcase, ChevronDown, ChevronRight, Eye, EyeOff, Hand, HeartPulse, ImagePlus, MapPin, MessageCircle, RefreshCw, Settings2, Smile, Volume2, VolumeX, X } from 'lucide-react';
import { loadCharacters } from '@/lib/character-storage';
import { loadVnScenes, loadVnSprites, findSpriteAsset } from '@/lib/vn-asset-storage';
import { getWorldLook, getWorldPortraitLayout, getWorldRole, patchWorldPreferences, setWorldRole, worldMaps } from '@/lib/world-storage';
import { loadWorldTouchMask, type WorldTouchHit, type WorldTouchMask } from '@/lib/world-touch';
import { resolveVoiceConfig, synthesizeSpeech, playAudioBlobViaMediaElement } from '@/lib/tts-service';
import type { WorldDefinition, WorldPortraitLayout } from '@/lib/world-types';
import { WorldHeader, WorldNotice, WorldStateCards, useWorldData } from './world-ui';
import type { WorldImageRequest } from './world-image-composer';
import { WorldPortraitStage } from './world-portrait-stage';
import styles from './world.module.css';
type Reaction = {
    action: string;
    line: string;
    mood: string;
    spriteId?: string;
    audio?: Blob;
};
type RolePreview = {
    spriteId: string;
    layout: WorldPortraitLayout;
    mask: WorldTouchMask | null;
    showMask: boolean;
    live: boolean;
};
const hitMessages = {
    transparent: '透明区域',
    outside: '未命中 · 图片外',
    unconfigured: '尚未配置触摸区域',
    miss: '未命中 · 没有标记的部位',
    loading: '图片尚未就绪',
};
const statusItems = [
    { key: 'work', label: '工作', icon: Briefcase },
    { key: 'body', label: '身体', icon: HeartPulse },
    { key: 'mood', label: '心情', icon: Smile },
] as const;
export function WorldRole({ characterId, world, onBack, onSettings, onImage, onMeet, onLegacy, onTouchEdit, preview }: {
    characterId: string;
    world?: WorldDefinition;
    onBack?: () => void;
    onSettings?: () => void;
    onImage?: (r: WorldImageRequest) => void;
    onMeet?: () => void;
    onLegacy?: () => void;
    onTouchEdit?: (spriteId: string) => void;
    preview?: RolePreview;
}) {
    const data = useWorldData();
    const character = useMemo(() => loadCharacters().find(c => c.id === characterId), [characterId]);
    const savedState = world ? getWorldRole(world.id, characterId) : { worldId: '', characterId, work: { text: '未记录' }, body: { text: '未记录' }, mood: { text: '未记录' }, version: 0 };
    const look = getWorldLook(characterId), sprites = useMemo(() => loadVnSprites(characterId), [characterId, data]), scenes = useMemo(() => loadVnScenes(characterId), [characterId, data]);
    const [testMood, setTestMood] = useState('');
    const state = preview?.live && testMood ? { ...savedState, mood: { ...savedState.mood, text: testMood } } : savedState;
    const realSprite = preview ? undefined : sprites.find(s => s.id === state.spriteId) || sprites.find(s => s.id === look.moodSprites[state.mood.text]) || findSpriteAsset(sprites, state.mood.text, characterId) || sprites.find(s => s.id === look.spriteId) || sprites[0];
    const [testSpriteId, setTestSpriteId] = useState<string>();
    const sprite = preview ? sprites.find(s => s.id === (preview.live && testSpriteId || preview.spriteId)) : realSprite;
    const portrait = preview && sprite?.id === preview.spriteId ? preview.layout : sprite ? getWorldPortraitLayout(look, sprite) : look;
    const scene = scenes.find(s => s.id === state.sceneId) || scenes.find(s => s.id === look.sceneId);
    const location = world && worldMaps(world).find(map => map.id === state.mapId);
    const place = (location && location.pins.find(pin => pin.id === state.pinId)?.name) || location?.name || '未指定地点';
    const alive = useRef(true), run = useRef(0), request = useRef<AbortController | null>(null);
    const playback = useRef<{ abort: () => void } | null>(null);
    const inFlight = useRef(false);
    const cache = useRef(new Map<string, {
        at: number;
        result: Reaction;
    }>());
    const [reaction, setReaction] = useState<Reaction | null>(null), [notice, setNotice] = useState(''), [busy, setBusy] = useState<'touch' | 'status' | null>(null), [voice, setVoice] = useState(look.voice);
    const voiceEnabled = useRef(voice);
    const [expanded, setExpanded] = useState(!!data.prefs.roleStatusExpanded);
    const [clean, setClean] = useState(false);
    const [testStatus, setTestStatus] = useState('');
    const mask = useMemo(() => sprite?.id ? preview && sprite.id === preview.spriteId ? preview.mask : loadWorldTouchMask(characterId, sprite.id) : null, [characterId, sprite?.id, data, preview?.spriteId, preview?.mask]);
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; run.current++; request.current?.abort(); playback.current?.abort(); inFlight.current = false; };
    }, []);
    useEffect(() => {
        if (!preview) return;
        run.current++;
        request.current?.abort();
        playback.current?.abort();
        inFlight.current = false;
        cache.current.clear();
        setBusy(null);
        setTestSpriteId(undefined);
        setTestMood('');
        setReaction(null);
        setTestStatus('');
        setNotice('');
    }, [preview?.live, preview?.spriteId]);
    const audioJobs = useRef(new Map<string, Promise<Blob | null>>());
    const speak = async (result: Reaction, token: number) => { if (!voiceEnabled.current)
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
        if (!blob || !voiceEnabled.current || token !== run.current || !alive.current)
            return;
        result.audio = blob;
        playback.current?.abort();
        const audio = playAudioBlobViaMediaElement(blob);
        playback.current = audio;
        await audio.promise;
    }
    catch { /* Text remains available when audio is unavailable. */ } };
    const touch = async (hit: WorldTouchHit) => {
        if (preview) {
            setTestStatus(hit.kind === 'hit' ? `命中 · ${hit.part}` : hitMessages[hit.kind]);
            if (!preview.live) return;
        }
        if (!world?.characterIds.includes(characterId) || !sprite || inFlight.current)
            return;
        const part = hit.kind === 'hit' ? hit.part : !preview && hit.kind === 'unconfigured' ? '身体' : null;
        if (!part) return;
        const before = getWorldRole(world.id, characterId), key = `${world.id}:${sprite.id}:${part}:${before.version}`, cached = cache.current.get(key), token = ++run.current;
        playback.current?.abort();
        setNotice('');
        if (cached && Date.now() - cached.at < look.cooldown * 1000) {
            setReaction(cached.result);
            void speak(cached.result, token);
            return;
        }
        inFlight.current = true;
        setBusy('touch');
        const abort = new AbortController();
        request.current = abort;
        try {
            const result = await (await import('@/lib/world-engine')).generateWorldTouch(world.id, characterId, part, abort.signal);
            if (!alive.current || token !== run.current)
                return;
            if (preview) {
                if (result.spriteId) setTestSpriteId(result.spriteId);
                if (result.mood) setTestMood(result.mood);
            }
            else if (result.mood || result.spriteId)
                setWorldRole({ ...before, mood: { ...before.mood, text: result.mood || before.mood.text }, spriteId: result.spriteId || before.spriteId }, before.version);
            const after = preview ? before : getWorldRole(world.id, characterId);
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
            if (alive.current && token === run.current) {
                inFlight.current = false;
                setBusy(null);
            }
        }
    };
    const refreshRole = async () => {
        if (!world || inFlight.current) return;
        inFlight.current = true;
        setBusy('status');
        setNotice('');
        const abort = new AbortController();
        request.current = abort;
        try {
            await (await import('@/lib/world-engine')).refreshWorldRole(world.id, characterId, abort.signal);
        } catch (error) {
            if (alive.current) setNotice(error instanceof Error ? error.message : '更新失败');
        } finally {
            if (alive.current) { inFlight.current = false; setBusy(null); }
        }
    };
    const edit = sprite && onTouchEdit ? () => onTouchEdit(sprite.id) : undefined;
    return <section className={`${styles.page} ${styles.rolePage}`} data-preview={!!preview}>
      <WorldPortraitStage sprite={sprite} scene={scene} layout={portrait} mask={mask} showMask={preview?.showMask} name={character?.name} onEdit={edit} onHit={hit => void touch(hit)}>
        <div className={styles.roleTop} onClick={e => e.stopPropagation()}>
          {preview
            ? <div className={styles.previewIdentity}><strong>{character?.name || '角色'}</strong><small>{place}</small></div>
            : <WorldHeader title={character?.name || '角色'} onBack={() => onBack?.()}>
                {!clean && <button aria-label="角色设置" onClick={onSettings}><Settings2 size={19}/></button>}
                <button aria-label={clean ? '恢复界面' : '纯净模式'} aria-pressed={clean} onClick={() => setClean(value => !value)}>{clean ? <Eye size={19}/> : <EyeOff size={19}/>}</button>
              </WorldHeader>}
          {!preview && !clean && <div className={styles.rolePlace}><MapPin size={12}/>{place}</div>}
          {!clean && <div className={styles.statusGlass}>
            <button className={styles.statusToggle} aria-label={expanded ? '收起角色状态' : '展开角色状态'} aria-expanded={expanded} onClick={() => {
                setExpanded(!expanded);
                if (!preview) patchWorldPreferences({ roleStatusExpanded: !expanded });
            }}>
              {statusItems.map(({ key, label, icon: Icon }) => <span key={key}><Icon size={15}/>{label}<b>{state[key].value ?? '—'}</b></span>)}
              {expanded ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}
            </button>
            {expanded && <div className={styles.statusDetails}>
              <WorldStateCards state={state}/>
              <div className={styles.statusFoot}>
                <small>{state.updatedAt ? `更新于 ${new Date(state.updatedAt).toLocaleString('zh-CN')}` : '尚未更新'}</small>
                <button disabled={!!preview || !!busy || !world?.rootMapId} onClick={() => void refreshRole()}><RefreshCw size={14}/>更新状态</button>
              </div>
            </div>}
          </div>}
        </div>
        {(!clean || preview) && <div className={styles.roleControls} onClick={e => e.stopPropagation()}>
          <div className={styles.roleToolbar}>
            <button aria-label="生成角色背景" disabled={!onImage} onClick={() => onImage?.({ kind: 'scene', worldId: world?.id, characterId })}><ImagePlus size={18}/></button>
            <button aria-label="编辑触摸区域" disabled={!edit} onClick={edit}><Hand size={18}/></button>
            <button aria-label={voice ? '关闭点触语音' : '开启点触语音'} aria-pressed={voice} disabled={!!preview && !preview.live} onClick={() => { voiceEnabled.current = !voice; setVoice(!voice); playback.current?.abort(); }}>{voice ? <Volume2 size={18}/> : <VolumeX size={18}/>}</button>
            <button onClick={onLegacy} disabled={!onLegacy} aria-label="查看原漫卷章节"><BookOpen size={18}/></button>
          </div>
          <button className={styles.meetButton} disabled={!world || !onMeet} onClick={onMeet}><MessageCircle size={18}/>见面</button>
        </div>}
        {(!clean || preview) && (busy || reaction || notice || testStatus || !world) && <div className={styles.touchResponse} onClick={e => e.stopPropagation()}>
          {busy ? <p role="status">{busy === 'status' ? '正在更新状态…' : '正在回应…'}</p> : <>
            {reaction && <><button aria-label="收起点触回应" onClick={() => setReaction(null)}><X size={15}/></button>{reaction.action && <small>{reaction.action}</small>}<p>{reaction.line}</p></>}
            {testStatus && <small role="status">{testStatus}</small>}
            <WorldNotice text={notice}/>
            {!world && !preview && <small>在世界设置中将角色加入世界，即可点触与见面。</small>}
          </>}
        </div>}
      </WorldPortraitStage>
    </section>;
}
