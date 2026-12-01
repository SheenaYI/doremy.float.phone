'use client';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, ImagePlus, MapPin, Minus, Plus, RefreshCw, Settings2, Users, X } from 'lucide-react';
import { getWorldRole, loadWorldActivities, loadWorldReports, WORLD_EVENT, worldMaps, worldTime } from '@/lib/world-storage';
import { loadCharacters } from '@/lib/character-storage';
import { loadVnScenes } from '@/lib/vn-asset-storage';
import type { VnMapPin } from '@/lib/vn-map-storage';
import type { WorldDefinition, WorldRoleState } from '@/lib/world-types';
import { WorldAsset, WorldHeader, WorldNotice, useWorldData } from './world-ui';
import styles from './world.module.css';
type Location = {
    mapId?: string;
    pinId?: string;
    sceneId?: string;
};
const Pin = memo(function Pin({ pin, onEnter }: {
    pin: VnMapPin;
    onEnter: (id: string) => void;
}) { return <button className={styles.mapPin} style={{ left: `${pin.x}%`, top: `${pin.y}%` }} onClick={() => onEnter(pin.id)} aria-label={`进入${pin.name}`}><MapPin size={23} fill="#fff" strokeWidth={1.5}/><span>{pin.name}{pin.childMapId ? ' ›' : ''}</span></button>; });
const RoleMarker = memo(function RoleMarker({ state, x, y, name, avatar, onMeet }: {
    state: WorldRoleState;
    x: number;
    y: number;
    name: string;
    avatar?: string | null;
    onMeet: (id: string) => void;
}) { return <button className={styles.mapRole} style={{ left: `${x}%`, top: `${y}%` }} onClick={() => onMeet(state.characterId)} aria-label={`与${name}见面`} title={`${name} · ${state.work.text}`}><WorldAsset id={avatar} alt={name} className={styles.avatar}/></button>; });
export function WorldMap({ world, onBack, onSettings, onImage, onMeet, onPickMeet }: {
    world: WorldDefinition;
    onBack: () => void;
    onSettings: () => void;
    onImage: (kind: 'map' | 'scene', referenceAssetId?: string) => void;
    onMeet: (ids: string[], location: Location) => void;
    onPickMeet: (location: Location) => void;
}) {
    const data = useWorldData();
    const characters = useMemo(loadCharacters, []);
    const maps = useMemo(() => worldMaps(world), [world]);
    const [activeId, setActiveId] = useState(world.rootMapId);
    const [scenePin, setScenePin] = useState<string>();
    const [size, setSize] = useState({ w: 390, h: 500 });
    const [aspect, setAspect] = useState(1);
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [activities, setActivities] = useState(() => loadWorldActivities(world.id));
    const [reports, setReports] = useState(() => loadWorldReports(world.id));
    const [expanded, setExpanded] = useState(true), [details, setDetails] = useState(false), [busy, setBusy] = useState<string | null>(null), [notice, setNotice] = useState('');
    const viewport = useRef<HTMLDivElement>(null);
    const drag = useRef<{
        x: number;
        y: number;
        px: number;
        py: number;
    } | null>(null);
    const controller = useRef<AbortController | null>(null);
    const busyRef = useRef(false);
    const map = maps.find(m => m.id === activeId) || maps.find(m => m.id === world.rootMapId);
    const pin = map?.pins.find(p => p.id === scenePin);
    const scene = loadVnScenes().find(s => s.name === pin?.sceneName);
    const location = useMemo(() => ({ mapId: map?.id, pinId: pin?.id, sceneId: scene?.id }), [map?.id, pin?.id, scene?.id]);
    const width = Math.min(size.w, size.h * aspect), height = width / aspect;
    useEffect(() => { const element = viewport.current; if (!element)
        return; const resize = new ResizeObserver(entries => { const r = entries[0]?.contentRect; if (r)
        setSize({ w: r.width, h: r.height }); }); resize.observe(element); return () => resize.disconnect(); }, []);
    useEffect(() => { setZoom(1); setPan({ x: 0, y: 0 }); setAspect(1); }, [map?.assetId, scene?.assetId]);
    useEffect(() => { const update = (event: Event) => { const d = (event as CustomEvent).detail; if (d?.worldId === world.id && (d.kind === 'activity' || d.kind === 'report')) {
        setActivities(loadWorldActivities(world.id));
        setReports(loadWorldReports(world.id));
    } }; window.addEventListener(WORLD_EVENT, update); return () => { window.removeEventListener(WORLD_EVENT, update); controller.current?.abort(); }; }, [world.id]);
    const enter = useCallback((id: string) => { const target = map?.pins.find(p => p.id === id); if (!target)
        return; if (target.childMapId) {
        setActiveId(target.childMapId);
        setScenePin(undefined);
    }
    else
        setScenePin(target.id); }, [map]);
    const meet = useCallback((id: string) => { const state = getWorldRole(world.id, id); onMeet([id], { mapId: state.mapId || map?.id, pinId: state.pinId, sceneId: loadVnScenes().find(s => s.name === map?.pins.find(p => p.id === state.pinId)?.sceneName)?.id }); }, [world.id, map, onMeet]);
    const refresh = async (id?: string) => {
        if (busyRef.current)
            return;
        busyRef.current = true;
        setNotice('');
        setBusy(id || 'all');
        const abort = new AbortController();
        controller.current = abort;
        const failures: string[] = [];
        try {
            for (const characterId of id ? [id] : world.characterIds) {
                if (abort.signal.aborted)
                    break;
                try {
                    await (await import('@/lib/world-engine')).refreshWorldRole(world.id, characterId, abort.signal);
                }
                catch (error) {
                    if (!abort.signal.aborted)
                        failures.push(`${characters.find(c => c.id === characterId)?.name || '角色'}：${error instanceof Error ? error.message : '更新失败'}`);
                }
            }
            if (failures.length)
                setNotice(failures.join('；'));
        }
        finally {
            busyRef.current = false;
            setBusy(null);
            controller.current = null;
        }
    };
    const visibleRoles = data.roles.filter(r => r.worldId === world.id && r.mapId === map?.id && (!scenePin || r.pinId === scenePin) && world.characterIds.includes(r.characterId));
    return <section className={`${styles.page} ${styles.mapPage}`}>
    <WorldHeader title={scene?.name || map?.name || world.name} onBack={() => { if (scenePin) {
        setScenePin(undefined);
        return;
    } if (map?.parentId) {
        setActiveId(map.parentId);
        return;
    } onBack(); }}><button aria-label="地图设置" onClick={onSettings}><Settings2 size={20}/></button></WorldHeader>
    <div className={styles.mapCanvas} ref={viewport} onPointerDown={e => { if ((e.target as HTMLElement).closest('button'))
        return; drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { const d = drag.current; if (d)
        setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <div className={styles.mapHeading}><h2>{world.name}</h2><span>{worldTime(world).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })} · {world.weather}</span></div>
      {map ? <div className={styles.mapBoard} style={{ width, height, transform: `translate(-50%,-50%) translate(${pan.x}px,${pan.y}px) scale(${zoom})` }}>
        <WorldAsset id={scene?.assetId || map.assetId} alt={scene?.name || map.name} priority onLoad={(w, h) => setAspect(w / h)}/>
        {!scenePin && map.pins.map(p => <Pin key={p.id} pin={p} onEnter={enter}/>)}
        {visibleRoles.map((state, index) => { const at = map.pins.find(p => p.id === state.pinId); const c = characters.find(c => c.id === state.characterId); if (!c)
            return null; const together = visibleRoles.filter(r => r.pinId === state.pinId); const offset = together.findIndex(r => r.characterId === state.characterId) - (together.length - 1) / 2; return <RoleMarker key={state.characterId} state={state} x={scenePin ? 50 + offset * 12 : (at?.x ?? 50) + offset * 8} y={scenePin ? 60 : (at?.y ?? 50) + 9} name={c.name} avatar={c.avatar} onMeet={meet}/>; })}
      </div> : <div className={styles.empty}><MapPin size={32} strokeWidth={1}/><p>为这个世界选择一张根地图，就可以开始探索。</p><button className={styles.primary} onClick={onSettings}>设置根地图</button></div>}
      <div className={styles.mapTools}><button aria-label="放大地图" onClick={() => setZoom(z => Math.min(3, z + .25))}><Plus size={19}/></button><button aria-label="缩小地图" onClick={() => setZoom(z => Math.max(.6, z - .25))}><Minus size={19}/></button><button aria-label="生成或修改地图" onClick={() => onImage(scene ? 'scene' : 'map', scene?.assetId || map?.assetId)}><ImagePlus size={19}/></button>{scenePin && <button aria-label="在此选择角色见面" onClick={() => onPickMeet(location)}><Users size={19}/></button>}</div>
    </div>
    <div className={styles.mapFooter}><header><button aria-expanded={expanded} onClick={() => setExpanded(v => !v)}><h3>角色动态</h3><ChevronDown size={16} style={{ transform: expanded ? 'rotate(180deg)' : undefined }}/></button><div><button disabled={!!busy || !world.characterIds.length || !map} onClick={() => void refresh()}><RefreshCw size={14} className={busy ? styles.spinner : undefined}/>{busy ? '更新中' : '更新'}</button><button onClick={() => setDetails(true)}>详情<ChevronRight size={14}/></button></div></header>
      {expanded && <div className={styles.mapFeed}>{activities.length ? activities.slice(-4).reverse().map(a => <article className={styles.feedItem} key={a.id}><strong>{characters.find(c => c.id === a.characterId)?.name || '角色'}</strong><time>{new Date(a.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</time><p>{a.text}</p></article>) : <p className={styles.hint}>点击更新后，角色的位置和动态会显示在地图上。</p>}</div>}
      <WorldNotice text={notice}/>
    </div>
    {details && <section className={styles.layer}><div className={styles.page}><WorldHeader title="动态与报告" onBack={() => setDetails(false)}/><div className={styles.scroll}>
      <p className={styles.hint}>只汇总已记录的动态。保存报告不会自动更新角色位置。</p><div className={styles.actions}>{([1, 3, 7] as const).map(days => <button disabled={!!busy} key={days} onClick={async () => { if (busyRef.current)
            return; busyRef.current = true; setBusy('report'); setNotice(''); try {
            await (await import('@/lib/world-engine')).makeWorldReport(world.id, days);
        }
        catch (e) {
            setNotice(e instanceof Error ? e.message : '保存失败');
        }
        finally {
            busyRef.current = false;
            setBusy(null);
        } }}>保存近{days === 1 ? '一天' : days === 3 ? '三天' : '一周'}</button>)}</div>
      <WorldNotice text={notice}/><div className={styles.sectionHead}><h2>世界中的角色</h2></div>{world.characterIds.map(id => { const c = characters.find(c => c.id === id); const state = getWorldRole(world.id, id); return <div className={styles.listRow} key={id}><WorldAsset id={c?.avatar} alt={c?.name} className={styles.avatar}/><span><strong>{c?.name || '角色'}</strong><small>{maps.find(m => m.id === state.mapId)?.name || '尚未定位'} · {state.work.text}</small></span><button disabled={!!busy} onClick={() => void refresh(id)}>更新</button></div>; })}
      <div className={styles.sectionHead}><h2>已保存报告</h2></div>{reports.slice(-20).reverse().map(r => <details key={r.id} className={styles.report}><summary>{new Date(r.at).toLocaleDateString()} · 近{r.days}天</summary><p>{r.text}</p></details>)}{!reports.length && <p className={styles.hint}>还没有保存的报告。</p>}
      <div className={styles.sectionHead}><h2>活动记录</h2></div>{activities.slice(-100).reverse().map(a => <article key={a.id} className={styles.feedItem}><strong>{characters.find(c => c.id === a.characterId)?.name}</strong><time>{new Date(a.at).toLocaleString()}</time><p>{a.text}</p></article>)}
    </div></div></section>}
  </section>;
}
