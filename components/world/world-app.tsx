'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Map, MapPin, Plus, Settings2, UserRound } from 'lucide-react';
import { loadCharacters } from '@/lib/character-storage';
import { createWorldVnSession, continueCharacterVnSession, createOrGetVnSession, getVnSessionById, hydrateVnStorage, startNewChapter } from '@/lib/vn-storage';
import { loadVnMaps, saveVnMap } from '@/lib/vn-map-storage';
import { loadVnScenes, loadVnSprites } from '@/lib/vn-asset-storage';
import { getWorldRole, getWorldLook, saveWorldLook, patchWorldPreferences, updateWorld, worldMaps, inheritWorldsFromVnMaps } from '@/lib/world-storage';
import type { WorldGalleryImage, WorldMeetingContext } from '@/lib/world-types';
import { WorldAsset, WorldHeader, WorldBusy, WorldNotice, useWorldData } from './world-ui';
const WorldMap = dynamic(() => import('./world-map').then(m => m.WorldMap), { loading: () => <WorldBusy label="正在打开地图…"/> });
const WorldRole = dynamic(() => import('./world-role').then(m => m.WorldRole), { loading: () => <WorldBusy label="正在打开角色…"/> });
import type { WorldSettingsTab } from './world-settings';
import type { WorldImageRequest } from './world-image-composer';
import styles from './world.module.css';
const VnSelect = dynamic(() => import('../vn/vn-select').then(m => m.VnSelect), { loading: () => <WorldBusy label="正在打开角色选择…"/> });
const VnPlayer = dynamic(() => import('../vn/vn-player').then(m => m.VnPlayer), { loading: () => <WorldBusy label="正在准备见面…"/> });
const VnChapters = dynamic(() => import('../vn/vn-chapters').then(m => m.VnChapters), { loading: () => <WorldBusy label="正在打开章节…"/> });
const Settings = dynamic(() => import('./world-settings').then(m => m.WorldSettings), { loading: () => <WorldBusy label="正在打开设置…"/> });
const ImageComposer = dynamic(() => import('./world-image-composer'), { loading: () => <WorldBusy label="正在打开生图…"/> });
const PortraitStudio = dynamic(() => import('./world-portrait-studio'), { loading: () => <WorldBusy label="正在打开立绘工作室…"/> });
type View = 'home' | 'worlds' | 'map' | 'roles' | 'role' | 'meeting';
type Location = {
    mapId?: string;
    pinId?: string;
    sceneId?: string;
};
type Meeting = {
    sessionId: string;
    characterId: string;
    chapterIndex: number;
    portraitSurface?: 'story' | 'meeting';
};
export default function WorldApp({ onClose }: {
    onClose: () => void;
}) {
    const data = useWorldData();
    const theme = data.prefs.theme === 'dark' ? 'dark' : 'light';
    const vnTheme = theme === 'dark' ? 'default' : 'ivory';
    const [view, setView] = useState<View>('home'), [characterId, setCharacterId] = useState(''), [settings, setSettings] = useState<WorldSettingsTab>(), [image, setImage] = useState<WorldImageRequest>(), [touch, setTouch] = useState<string>(), [meeting, setMeeting] = useState<Meeting>(), [chapters, setChapters] = useState<Meeting>(), [notice, setNotice] = useState(''), [leaving, setLeaving] = useState<'map' | 'roles'>();
    const previous = useRef<View>('role'), pickLocation = useRef<Location | undefined>(undefined), navTimer = useRef<ReturnType<typeof setTimeout> | null>(null), welcomed = useRef(false);
    const world = data.worlds.find(w => w.id === data.prefs.lastWorldId) || data.worlds[0];
    useEffect(() => {
        const raw = sessionStorage.getItem('float-living-chapter');
        if (!raw) return;
        let mounted = true;
        void hydrateVnStorage().then(() => {
            if (!mounted) return;
            sessionStorage.removeItem('float-living-chapter');
            const target = JSON.parse(raw) as { id: string; target: string };
            const session = getVnSessionById(target.id);
            const chapter = session?.chapters.find(item => item.id === target.target);
            if (!session || !chapter) { setNotice('关联的章节已不可用'); return; }
            const targetWorldId = (session.worldContext || session.meetingContext)?.worldId;
            if (targetWorldId) patchWorldPreferences({ lastWorldId: targetWorldId });
            setCharacterId(session.characterId);
            setMeeting({ sessionId: session.id, characterId: session.characterId, chapterIndex: chapter.index, portraitSurface: 'story' });
            setView('meeting');
        }).catch(() => { if (mounted) setNotice('无法打开关联章节'); });
        return () => { mounted = false; };
    }, []);
    useEffect(() => { inheritWorldsFromVnMaps(loadCharacters().map(character => character.id)); }, []);
    useEffect(() => { if (view === 'home')
        welcomed.current = true; return () => { if (navTimer.current)
        clearTimeout(navTimer.current); }; }, [view]);
    const go = (next: View) => { setView(next); setNotice(''); };
    const openPortal = (target: 'map' | 'roles') => { if (leaving)
        return; setLeaving(target); const next = target === 'map' ? 'worlds' : 'roles'; const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260; navTimer.current = setTimeout(() => { setLeaving(undefined); go(next); }, duration); };
    const meet = useCallback((ids: string[], location: Location = {}, worldId = world?.id) => {
        try {
            const selected = data.worlds.find(w => w.id === worldId);
            if (!selected)
                throw new Error('请先建立世界');
            const members = [...new Set(ids)];
            if (!members.length || members.length > 8 || members.some(id => !selected.characterIds.includes(id)))
                throw new Error('请选择当前世界内的1至8位角色');
            const state = getWorldRole(selected.id, members[0]), look = getWorldLook(members[0]);
            const maps = worldMaps(selected);
            const map = maps.find(m => m.id === (location.mapId || state.mapId)) || maps.find(m => m.id === selected.rootMapId);
            const pin = map?.pins.find(p => p.id === (location.pinId || state.pinId));
            const scene = loadVnScenes().find(s => s.id === (location.sceneId || state.sceneId || look.sceneId) || s.name === pin?.sceneName);
            const context: WorldMeetingContext = { worldId: selected.id, mapId: map?.id, pinId: pin?.id, sceneId: scene?.id, participantIds: members };
            const session = members.length === 1 ? continueCharacterVnSession(members[0], context) : createWorldVnSession(members[0], context);
            let chapter = session.chapters[session.activeChapterIndex];
            if (!chapter || chapter.archived) {
                chapter = session.chapters.slice().reverse().find(c => !c.archived)!;
                if (!chapter)
                    chapter = startNewChapter(session.id, session.chapters.length ? '新的见面' : '初次见面')!;
            }
            patchWorldPreferences({ lastWorldId: selected.id });
            setCharacterId(session.characterId);
            setMeeting({ sessionId: session.id, characterId: session.characterId, chapterIndex: chapter.index });
            setSettings(undefined);
            setChapters(undefined);
            setNotice('');
            setView('meeting');
        }
        catch (e) {
            setNotice(e instanceof Error ? e.message : '无法进入见面');
        }
    }, [data.worlds, world?.id]);
    const mapMeet = useCallback((ids: string[], location: Location) => { previous.current = 'map'; meet(ids, location); }, [meet]);
    const openLegacy = () => { const session = createOrGetVnSession(characterId); setChapters({ sessionId: session.id, characterId, chapterIndex: session.activeChapterIndex, portraitSurface: 'story' }); };
    const useImage = async (result: WorldGalleryImage, scope?: 'scene' | 'chapter') => {
        try {
            if (result.kind === 'cg' && result.sessionId && result.chapterIndex !== undefined) {
                const { selectWorldChapterImage } = await import('@/lib/world-image');
                await selectWorldChapterImage(result, scope || 'chapter', image?.sceneName);
            }
            else if (result.kind === 'map') {
                const map = loadVnMaps().find(m => m.id === image?.targetMapId);
                if (map)
                    saveVnMap({ ...map, assetId: result.assetId });
                else {
                    const generated = loadVnMaps().find(m => m.assetId === result.assetId);
                    const w = data.worlds.find(w => w.id === result.worldId);
                    if (w && generated) {
                        if (!w.rootMapId)
                            updateWorld({ ...w, rootMapId: generated.id });
                        else
                            saveVnMap({ ...generated, parentId: w.rootMapId });
                    }
                }
            }
            else if (result.characterId) {
                const look = getWorldLook(result.characterId);
                if (result.kind === 'portrait') {
                    const sprite = loadVnSprites(result.characterId).find(s => s.assetId === result.assetId);
                    if (sprite)
                        saveWorldLook({ ...look, spriteId: sprite.id });
                }
                else {
                    const scene = loadVnScenes(result.characterId).find(s => s.assetId === result.assetId);
                    if (scene)
                        saveWorldLook({ ...look, sceneId: scene.id });
                }
            }
            setImage(undefined);
        }
        catch (e) {
            setNotice(e instanceof Error ? e.message : '应用图片失败');
        }
    };
    const openChapter = (sessionId: string, index: number, portraitSurface = meeting?.sessionId === sessionId ? meeting.portraitSurface : undefined) => { const session = getVnSessionById(sessionId); if (!session)
        return; setMeeting({ sessionId, characterId: session.characterId, chapterIndex: index, portraitSurface }); setCharacterId(session.characterId); setSettings(undefined); setChapters(undefined); setView('meeting'); };
    let content;
    if (touch)
        content = <PortraitStudio characterId={characterId} world={world} initialSpriteId={touch} initialMode="regions" onClose={() => setTouch(undefined)}/>;
    else if (settings)
        content = <Settings initialTab={settings} worldId={world?.id} characterId={characterId || undefined} sessionId={meeting?.sessionId} chapterIndex={meeting?.chapterIndex} onClose={() => setSettings(undefined)} onMeet={(ids, id) => meet(ids, pickLocation.current, id)} onChapter={openChapter} onImage={setImage} onUseImage={useImage}/>;
    else if (view === 'home')
        content = <section className={styles.page}><WorldHeader title="世界" onBack={onClose}><button aria-label="世界设置" onClick={() => setSettings('home')}><Settings2 size={20}/></button></WorldHeader><main className={styles.home}>
    <h2 className={styles.welcome} style={welcomed.current ? { animation: 'none' } : undefined}><span>Welcome to</span><span>my world.</span></h2>
    <button className={styles.portal} data-leaving={leaving === 'map'} onClick={() => openPortal('map')}><span className={styles.portalVisual}>{data.prefs.mapHeroAssetId ? <WorldAsset id={data.prefs.mapHeroAssetId} alt="" priority/> : <svg className={styles.portalSketch} viewBox="0 0 360 150" fill="none" aria-hidden="true"><path d="M-20 120 65 54 150 86 248 15 390 45M24-10 87 38 70 160M155-10 177 44 239 86 216 170M-5 20 125 15 163 59 350 113" stroke="currentColor" strokeWidth="1.2"/><path d="M-10 70 100 103 180 67 320 52 370 64" stroke="currentColor" strokeWidth="7" strokeOpacity=".12"/>{[[65, 54], [150, 86], [248, 15], [239, 86]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="7" fill="var(--world-bg)" stroke="currentColor"/><circle cx={x} cy={y} r="2" fill="currentColor"/></g>)}</svg>}</span><span className={styles.portalLabel}><span><strong>地图</strong><small>{data.worlds.length ? `${data.worlds.length} 个世界，等待探索` : '从一张地图，走进你的世界'}</small></span><ArrowRight size={21} strokeWidth={1.3}/></span></button>
    <button className={styles.portal} data-leaving={leaving === 'roles'} onClick={() => openPortal('roles')}><span className={styles.portalVisual}>{data.prefs.roleHeroAssetId ? <WorldAsset id={data.prefs.roleHeroAssetId} alt="" priority/> : <span style={{ display: 'grid', placeItems: 'center', height: '100%', background: 'var(--world-soft)' }}><UserRound size={80} strokeWidth={.7} color="var(--world-muted)"/></span>}</span><span className={styles.portalLabel}><span><strong>角色</strong><small>靠近一点，和 TA 见面</small></span><ArrowRight size={21} strokeWidth={1.3}/></span></button>
  </main></section>;
    else if (view === 'worlds')
        content = <section className={styles.page}><WorldHeader title="选择世界" onBack={() => go('home')}><button aria-label="管理世界" onClick={() => setSettings('map')}><Plus size={20}/></button></WorldHeader><div className={`${styles.scroll} ${styles.worldList}`}>{data.worlds.map(w => { const root = loadVnMaps().find(m => m.id === w.rootMapId); return <button key={w.id} className={styles.worldChoice} onClick={() => { patchWorldPreferences({ lastWorldId: w.id }); go('map'); }}><span><strong>{w.name}</strong><small>{w.characterIds.length} 位角色 · {root?.name || '尚未设置根地图'}</small></span><span className={styles.worldChoiceImage}><WorldAsset id={root?.assetId} alt=""/></span><ArrowRight size={19}/></button>; })}{!data.worlds.length && <div className={styles.empty}><Map size={36} strokeWidth={1}/><p>先为这个世界命名，再加入地图和角色。</p><button className={styles.primary} onClick={() => setSettings('map')}>建立第一个世界</button></div>}</div></section>;
    else if (view === 'map' && world)
        content = <WorldMap world={world} onBack={() => go('worlds')} onSettings={() => setSettings('map')} onImage={(kind, ref) => setImage({ kind, worldId: world.id, referenceAssetId: ref, targetMapId: kind === 'map' ? loadVnMaps().find(m => m.assetId === ref)?.id : undefined })} onMeet={mapMeet} onPickMeet={location => { pickLocation.current = location; go('roles'); }}/>;
    else if (view === 'roles')
        content = <VnSelect vnTheme={vnTheme} onClose={() => { pickLocation.current = undefined; go('home'); }} onSettings={() => setSettings('character')} characterIds={world?.characterIds} renderImage={(id, avatar) => { const look = getWorldLook(id); const sprite = data.prefs.roleCard === 'sprite' ? (loadVnSprites(id).find(s => s.id === look.spriteId) || loadVnSprites(id)[0]) : undefined; return <WorldAsset id={sprite?.assetId || avatar} alt="" contain={!!sprite}/>; }} onSelect={id => { setCharacterId(id); if (pickLocation.current) {
            previous.current = 'map';
            meet([id], pickLocation.current);
        }
        else
            go('role'); }} onOpenAssets={() => setSettings('interaction')}/>;
    else if (view === 'role' && characterId)
        content = <WorldRole characterId={characterId} world={world?.characterIds.includes(characterId) ? world : undefined} onBack={() => go('roles')} onSettings={() => setSettings('character')} onImage={setImage} onMeet={() => { previous.current = 'role'; meet([characterId]); }} onLegacy={openLegacy} onTouchEdit={setTouch}/>;
    else if (view === 'meeting' && meeting)
        content = null;
    else
        content = <div className={styles.empty}><p>当前世界暂不可用。</p><button onClick={() => go('home')}>返回首页</button></div>;
    return <div className={styles.app} data-world-theme={theme}>{view === 'meeting' && meeting ? <VnPlayer key={`${meeting.sessionId}:${meeting.chapterIndex}`} {...meeting} vnTheme={vnTheme} worldMode inactive={!!image || !!chapters || !!settings} onClose={() => go(previous.current)} onChapterEnd={() => setChapters(meeting)} onOpenChapters={() => setChapters(meeting)} onImage={setImage} onWorldMeet={(ids, id) => meet(ids, {}, id)} onWorldChapter={openChapter}/> : null}{content && <div className={styles.layer} inert={!!image}>{content}</div>}{image && <div className={styles.imageOverlay}><ImageComposer request={image} onClose={() => setImage(undefined)} onUse={useImage}/></div>}{notice && <div style={{ position: 'absolute', left: 16, right: 16, bottom: 80, zIndex: 80 }}><WorldNotice text={notice}/><button onClick={() => setNotice('')}>关闭提示</button></div>}{chapters && <div className={styles.chapterOverlay}><VnChapters key={chapters.sessionId} sessionId={chapters.sessionId} characterId={chapters.characterId} vnTheme={vnTheme} onClose={() => setChapters(undefined)} onSelect={index => openChapter(chapters.sessionId, index, chapters.portraitSurface)}/></div>}</div>;
}
